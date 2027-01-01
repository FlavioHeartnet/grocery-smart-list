import {
  arrayUnion,
  collection,
  deleteField,
  doc,
  getDoc,
  getDocs,
  increment,
  onSnapshot,
  orderBy,
  query,
  setDoc,
  updateDoc,
  writeBatch,
  type DocumentReference,
  type Firestore,
} from "firebase/firestore";
import { getFirebaseDb } from "@/lib/firebase/client";
import {
  computeNormalizedUnitPrice,
  slugifyCanonicalKey,
} from "@/lib/normalization";
import {
  buildPriceHistoryEntryId,
  itemToPriceHistoryEntry,
  recomputeProductSummary,
} from "@/lib/repository/analyticsAggregator";
import type {
  AddItemInput,
  CreateTripInput,
  EnsureHouseholdUserInput,
  GroceryRepository,
  Unsubscribe,
  UpdateItemInput,
  UpdateTripInput,
} from "@/lib/repository/types";
import type {
  Household,
  PriceHistoryEntry,
  ProductSummary,
  ShoppingItem,
  ShoppingTrip,
  UnitType,
  UserProfile,
} from "@/types/grocery";

const INVITE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const MAX_BATCH_OPS = 450;

const MAX_NAME_LEN = 200;
const MAX_CANONICAL_KEY_LEN = 120;
const MAX_CANONICAL_NAME_LEN = 200;
const MAX_BRAND_LEN = 100;
const MAX_RAW_TRANSCRIPT_LEN = 500;
const MAX_SUPERMARKET_NAME_LEN = 120;
const MAX_UNIT_PRICE = 1_000_000;

function roundCurrency(value: number): number {
  return Math.round(value * 100) / 100;
}

function roundQuantity(value: number): number {
  return Math.round(value * 10000) / 10000;
}

function clampStr(s: string, maxLen: number): string {
  return s.length > maxLen ? s.slice(0, maxLen) : s;
}

function generateInviteCode(): string {
  let code = "";
  for (let i = 0; i < 6; i += 1) {
    const idx = Math.floor(Math.random() * INVITE_ALPHABET.length);
    code += INVITE_ALPHABET[idx];
  }
  return code;
}

function stripUndefined<T extends Record<string, unknown>>(obj: T): Partial<T> {
  const result: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(obj)) {
    if (value !== undefined) {
      result[key] = value;
    }
  }
  return result as Partial<T>;
}

function requireDb(): Firestore {
  const db = getFirebaseDb();
  if (!db) {
    throw new Error(
      "Firebase não está configurado. Verifique as variáveis NEXT_PUBLIC_FIREBASE_*."
    );
  }
  return db;
}

/**
 * In Firebase Web SDK v9+ with persistentLocalCache, write Promises (setDoc,
 * updateDoc, deleteDoc, batch.commit) persist immediately to IndexedDB but do
 * not resolve until the server acknowledges them. When offline, attach a catch
 * handler and resolve immediately so the UI is never blocked.
 */
async function commitOfflineSafe(promise: Promise<void>): Promise<void> {
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    promise.catch((err) => {
      console.warn("Pending Firestore sync error:", err);
    });
    return;
  }
  await promise;
}

type BatchOp =
  | { type: "set"; ref: DocumentReference; data: Record<string, unknown> }
  | { type: "update"; ref: DocumentReference; data: Record<string, unknown> }
  | { type: "delete"; ref: DocumentReference };

interface BatchWriter {
  set(ref: DocumentReference, data: Record<string, unknown>): void;
  update(ref: DocumentReference, data: Record<string, unknown>): void;
  delete(ref: DocumentReference): void;
}

/**
 * Collects Firestore write operations and commits them in chunks of at most
 * MAX_BATCH_OPS (450) to stay safely below Firestore's 500-op WriteBatch limit.
 */
class BatchQueue implements BatchWriter {
  private ops: BatchOp[] = [];

  set(ref: DocumentReference, data: Record<string, unknown>): void {
    this.ops.push({ type: "set", ref, data });
  }

  update(ref: DocumentReference, data: Record<string, unknown>): void {
    this.ops.push({ type: "update", ref, data });
  }

  delete(ref: DocumentReference): void {
    this.ops.push({ type: "delete", ref });
  }

  async commitAll(db: Firestore): Promise<void> {
    for (let i = 0; i < this.ops.length; i += MAX_BATCH_OPS) {
      const chunk = this.ops.slice(i, i + MAX_BATCH_OPS);
      const batch = writeBatch(db);
      for (const op of chunk) {
        if (op.type === "set") {
          batch.set(op.ref, op.data);
        } else if (op.type === "update") {
          batch.update(op.ref, op.data);
        } else {
          batch.delete(op.ref);
        }
      }
      await commitOfflineSafe(batch.commit());
    }
  }
}

function resolveItemPrices(
  quantity: number,
  unit: UnitType,
  unitPrice: number,
  totalPrice?: number
): {
  quantity: number;
  unitPrice: number;
  totalPrice: number;
  normalizedUnitPrice: number;
  normalizedUnit: ReturnType<typeof computeNormalizedUnitPrice>["normalizedUnit"];
} {
  const safeQuantity = Number.isFinite(quantity) && quantity > 0 ? quantity : 1;
  const safeUnitPrice =
    Number.isFinite(unitPrice) && unitPrice >= 0 ? roundCurrency(unitPrice) : 0;

  let resolvedTotal: number;
  let resolvedUnitPrice = safeUnitPrice;

  if (
    typeof totalPrice === "number" &&
    Number.isFinite(totalPrice) &&
    totalPrice >= 0
  ) {
    resolvedTotal = roundCurrency(totalPrice);
    if (resolvedUnitPrice === 0 && resolvedTotal > 0) {
      resolvedUnitPrice = roundCurrency(resolvedTotal / safeQuantity);
    }
  } else {
    resolvedTotal = roundCurrency(safeQuantity * safeUnitPrice);
  }

  const { normalizedUnitPrice, normalizedUnit } = computeNormalizedUnitPrice(
    safeQuantity,
    unit,
    resolvedTotal
  );

  return {
    quantity: safeQuantity,
    unitPrice: resolvedUnitPrice,
    totalPrice: resolvedTotal,
    normalizedUnitPrice: Math.min(normalizedUnitPrice, MAX_UNIT_PRICE),
    normalizedUnit,
  };
}

interface PendingProductMutation {
  upserts: PriceHistoryEntry[];
  deletes: string[];
  canonicalNameHint?: string;
  normalizedUnitHint?: ProductSummary["normalizedUnit"];
}

function mergeProductSummaryIncrementally(
  canonicalKey: string,
  existing: ProductSummary,
  upserts: PriceHistoryEntry[],
  canonicalNameHint?: string,
  normalizedUnitHint?: ProductSummary["normalizedUnit"]
): ProductSummary {
  const sortedUpserts = [...upserts].sort((a, b) => {
    if (a.date !== b.date) {
      return a.date < b.date ? -1 : 1;
    }
    if (a.id !== b.id) {
      return a.id < b.id ? -1 : 1;
    }
    return 0;
  });

  const latestUpsert = sortedUpserts[sortedUpserts.length - 1];
  const existingLastDate = existing.lastPurchasedAt ?? "";
  const useLatestUpsert = latestUpsert.date >= existingLastDate;
  const effectiveUnit = useLatestUpsert
    ? (latestUpsert.normalizedUnit ?? normalizedUnitHint ?? existing.normalizedUnit)
    : existing.normalizedUnit;
  const existingMatchesUnit = existing.normalizedUnit === effectiveUnit;

  const positivePrices: number[] = [];
  if (existingMatchesUnit) {
    if (Number.isFinite(existing.minUnitPrice) && existing.minUnitPrice > 0) {
      positivePrices.push(existing.minUnitPrice);
    }
    if (Number.isFinite(existing.maxUnitPrice) && existing.maxUnitPrice > 0) {
      positivePrices.push(existing.maxUnitPrice);
    }
  }

  let addedSpent = 0;
  let addedQuantity = 0;
  for (const entry of sortedUpserts) {
    if (Number.isFinite(entry.totalPrice)) {
      addedSpent += entry.totalPrice;
    }
    if (entry.normalizedUnit === effectiveUnit) {
      if (
        Number.isFinite(entry.normalizedUnitPrice) &&
        entry.normalizedUnitPrice > 0
      ) {
        positivePrices.push(entry.normalizedUnitPrice);
      }
      if (Number.isFinite(entry.quantity)) {
        addedQuantity += entry.quantity;
      }
    }
  }

  const minUnitPrice =
    positivePrices.length > 0 ? roundCurrency(Math.min(...positivePrices)) : 0;
  const maxUnitPrice =
    positivePrices.length > 0 ? roundCurrency(Math.max(...positivePrices)) : 0;

  const baseQuantity =
    existingMatchesUnit && Number.isFinite(existing.totalQuantityBought)
      ? existing.totalQuantityBought
      : 0;

  const merged: ProductSummary = {
    canonicalKey,
    canonicalName: canonicalNameHint ?? existing.canonicalName,
    normalizedUnit: effectiveUnit,
    purchaseCount:
      (Number.isFinite(existing.purchaseCount) ? existing.purchaseCount : 0) +
      sortedUpserts.length,
    totalSpent: roundCurrency(
      (Number.isFinite(existing.totalSpent) ? existing.totalSpent : 0) +
        addedSpent
    ),
    totalQuantityBought: roundQuantity(baseQuantity + addedQuantity),
    minUnitPrice,
    maxUnitPrice,
    lastUnitPrice: useLatestUpsert
      ? roundCurrency(
          Number.isFinite(latestUpsert.normalizedUnitPrice)
            ? latestUpsert.normalizedUnitPrice
            : 0
        )
      : existing.lastUnitPrice,
    lastPurchasedAt: useLatestUpsert ? latestUpsert.date : existing.lastPurchasedAt,
  };

  const lastSupermarket = useLatestUpsert
    ? latestUpsert.supermarketName
    : existing.lastSupermarket;
  if (lastSupermarket) {
    merged.lastSupermarket = lastSupermarket;
  }

  return merged;
}

/**
 * Reads existing priceHistory docs (which resolve from local cache offline),
 * applies in-memory upserts/deletes, recomputes the ProductSummary, and queues
 * all priceHistory + product summary writes into the provided BatchWriter.
 */
async function stageProductSummaryRecompute(
  db: Firestore,
  batch: BatchWriter,
  householdId: string,
  canonicalKey: string,
  mutation: PendingProductMutation
): Promise<void> {
  const productRef = doc(db, "households", householdId, "products", canonicalKey);
  const historyCol = collection(
    db,
    "households",
    householdId,
    "products",
    canonicalKey,
    "priceHistory"
  );

  const historySnap = await getDocs(historyCol);
  const isUncachedOfflineHistory =
    historySnap.metadata.fromCache && historySnap.empty;

  const entriesMap = new Map<string, PriceHistoryEntry>();
  historySnap.docs.forEach((docSnap) => {
    entriesMap.set(docSnap.id, {
      ...(docSnap.data() as Omit<PriceHistoryEntry, "id">),
      id: docSnap.id,
    });
  });

  for (const deleteId of mutation.deletes) {
    entriesMap.delete(deleteId);
    batch.delete(doc(historyCol, deleteId));
  }

  for (const entry of mutation.upserts) {
    entriesMap.set(entry.id, entry);
    const { id: entryId, ...entryPayload } = entry;
    batch.set(
      doc(historyCol, entryId),
      stripUndefined(entryPayload as Record<string, unknown>)
    );
  }

  // Offline guard (C3): when priceHistory was never cached locally, avoid
  // overwriting or deleting an existing ProductSummary with partial data.
  if (isUncachedOfflineHistory) {
    const existingSnap = await getDoc(productRef);
    if (existingSnap.exists()) {
      if (mutation.upserts.length === 0) {
        return;
      }
      const existing = existingSnap.data() as ProductSummary;
      const merged = mergeProductSummaryIncrementally(
        canonicalKey,
        existing,
        mutation.upserts,
        mutation.canonicalNameHint,
        mutation.normalizedUnitHint
      );
      batch.set(
        productRef,
        stripUndefined(merged as unknown as Record<string, unknown>)
      );
      return;
    }
  }

  const allEntries = Array.from(entriesMap.values());
  if (allEntries.length === 0) {
    batch.delete(productRef);
    return;
  }

  let canonicalName = mutation.canonicalNameHint;
  let normalizedUnit = mutation.normalizedUnitHint;

  if (!canonicalName || !normalizedUnit) {
    const existingSnap = await getDoc(productRef);
    if (existingSnap.exists()) {
      const existing = existingSnap.data() as ProductSummary;
      canonicalName = canonicalName ?? existing.canonicalName;
      normalizedUnit = normalizedUnit ?? existing.normalizedUnit;
    }
  }

  const summary = recomputeProductSummary(
    canonicalKey,
    canonicalName ?? allEntries[0].itemName,
    normalizedUnit ?? allEntries[0].normalizedUnit,
    allEntries
  );

  if (!summary) {
    batch.delete(productRef);
    return;
  }

  batch.set(
    productRef,
    stripUndefined(summary as unknown as Record<string, unknown>)
  );
}

export const firestoreRepository: GroceryRepository = {
  async ensureUserHousehold(
    user: EnsureHouseholdUserInput
  ): Promise<Household> {
    const db = requireDb();
    const userRef = doc(db, "users", user.uid);
    const userSnap = await getDoc(userRef);

    if (userSnap.exists()) {
      const profile = userSnap.data() as UserProfile;
      if (profile.activeHouseholdId) {
        const hhRef = doc(db, "households", profile.activeHouseholdId);
        const hhSnap = await getDoc(hhRef);
        if (hhSnap.exists()) {
          return {
            ...(hhSnap.data() as Omit<Household, "id">),
            id: hhSnap.id,
          };
        }
      }
    }

    const now = new Date().toISOString();
    const householdRef = doc(collection(db, "households"));
    const inviteCode = generateInviteCode();

    const firstName = user.displayName.trim().split(/\s+/)[0] || "Minha";
    const household: Household = {
      id: householdRef.id,
      name: `Casa de ${firstName}`,
      memberIds: [user.uid],
      inviteCode,
      createdAt: now,
      updatedAt: now,
    };

    const { id: _ignoredId, ...householdPayload } = household;
    const trimmedPhotoURL = user.photoURL?.trim();

    const batch = writeBatch(db);
    batch.set(householdRef, householdPayload);
    batch.set(doc(db, "inviteCodes", inviteCode), {
      householdId: household.id,
      createdBy: user.uid,
      createdAt: now,
    });
    batch.set(
      userRef,
      stripUndefined({
        uid: user.uid,
        displayName: user.displayName,
        email: user.email,
        ...(trimmedPhotoURL ? { photoURL: trimmedPhotoURL } : {}),
        activeHouseholdId: household.id,
        householdIds: arrayUnion(household.id),
      }),
      { merge: true }
    );

    await commitOfflineSafe(batch.commit());
    return household;
  },

  async joinHouseholdByCode(
    user: EnsureHouseholdUserInput,
    inviteCode: string
  ): Promise<Household> {
    const db = requireDb();
    const normalizedCode = inviteCode.trim().toUpperCase();
    const inviteRef = doc(db, "inviteCodes", normalizedCode);
    const inviteSnap = await getDoc(inviteRef);

    if (!inviteSnap.exists()) {
      throw new Error("Código de convite inválido ou não encontrado.");
    }

    const { householdId } = inviteSnap.data() as { householdId: string };
    const now = new Date().toISOString();
    const householdRef = doc(db, "households", householdId);

    // Add the joining user to memberIds before reading the household doc
    // so Firestore Security Rules permit the subsequent getDoc.
    await updateDoc(householdRef, {
      memberIds: arrayUnion(user.uid),
      lastJoinCode: `${normalizedCode}:${user.uid}`,
      updatedAt: now,
    });

    const trimmedPhotoURL = user.photoURL?.trim();
    const userRef = doc(db, "users", user.uid);
    await setDoc(
      userRef,
      stripUndefined({
        uid: user.uid,
        displayName: user.displayName,
        email: user.email,
        ...(trimmedPhotoURL ? { photoURL: trimmedPhotoURL } : {}),
        activeHouseholdId: householdId,
        householdIds: arrayUnion(householdId),
      }),
      { merge: true }
    );

    const hhSnap = await getDoc(householdRef);
    if (!hhSnap.exists()) {
      throw new Error("Grupo doméstico não encontrado.");
    }

    return {
      ...(hhSnap.data() as Omit<Household, "id">),
      id: hhSnap.id,
    };
  },

  async listUserHouseholds(userId: string): Promise<Household[]> {
    const db = requireDb();
    const userSnap = await getDoc(doc(db, "users", userId));
    if (!userSnap.exists()) {
      return [];
    }

    const profile = userSnap.data() as UserProfile;
    const idSet = new Set<string>(
      Array.isArray(profile.householdIds) ? profile.householdIds : []
    );
    if (profile.activeHouseholdId) {
      idSet.add(profile.activeHouseholdId);
    }

    const ids = Array.from(idSet);
    if (ids.length === 0) {
      return [];
    }

    const snaps = await Promise.all(
      ids.map((id) =>
        getDoc(doc(db, "households", id)).catch(() => null)
      )
    );

    const households: Household[] = [];
    for (const snap of snaps) {
      if (!snap || !snap.exists()) continue;
      const hh: Household = {
        ...(snap.data() as Omit<Household, "id">),
        id: snap.id,
      };
      if (Array.isArray(hh.memberIds) && hh.memberIds.includes(userId)) {
        households.push(hh);
      }
    }
    return households;
  },

  async setActiveHousehold(
    user: EnsureHouseholdUserInput,
    householdId: string
  ): Promise<Household> {
    const db = requireDb();
    const householdRef = doc(db, "households", householdId);
    const hhSnap = await getDoc(householdRef);
    if (!hhSnap.exists()) {
      throw new Error("Grupo doméstico não encontrado.");
    }

    const household: Household = {
      ...(hhSnap.data() as Omit<Household, "id">),
      id: hhSnap.id,
    };
    if (!Array.isArray(household.memberIds) || !household.memberIds.includes(user.uid)) {
      throw new Error("Você não faz parte deste grupo doméstico.");
    }

    const trimmedPhotoURL = user.photoURL?.trim();
    const userRef = doc(db, "users", user.uid);
    await commitOfflineSafe(
      setDoc(
        userRef,
        stripUndefined({
          uid: user.uid,
          displayName: user.displayName,
          email: user.email,
          ...(trimmedPhotoURL ? { photoURL: trimmedPhotoURL } : {}),
          activeHouseholdId: householdId,
          householdIds: arrayUnion(householdId),
        }),
        { merge: true }
      )
    );

    return household;
  },

  subscribeHousehold(
    householdId: string,
    onChange: (household: Household | null) => void,
    onError?: (error: Error) => void
  ): Unsubscribe {
    const db = requireDb();
    const householdRef = doc(db, "households", householdId);
    return onSnapshot(
      householdRef,
      (snap) => {
        if (!snap.exists()) {
          onChange(null);
          return;
        }
        onChange({
          ...(snap.data() as Omit<Household, "id">),
          id: snap.id,
        });
      },
      (error) => {
        console.error("Firestore subscribeHousehold error:", error);
        onError?.(error);
      }
    );
  },

  subscribeTrips(
    householdId: string,
    onChange: (trips: ShoppingTrip[]) => void,
    onError?: (error: Error) => void
  ): Unsubscribe {
    const db = requireDb();
    const tripsQuery = query(
      collection(db, "households", householdId, "trips"),
      orderBy("startedAt", "desc")
    );
    return onSnapshot(
      tripsQuery,
      (snap) => {
        const trips: ShoppingTrip[] = snap.docs.map((docSnap) => ({
          ...(docSnap.data() as Omit<ShoppingTrip, "id">),
          id: docSnap.id,
        }));
        onChange(trips);
      },
      (error) => {
        console.error("Firestore subscribeTrips error:", error);
        onError?.(error);
      }
    );
  },

  async createTrip(
    householdId: string,
    input: CreateTripInput
  ): Promise<ShoppingTrip> {
    const db = requireDb();
    const now = new Date().toISOString();
    const tripRef = doc(collection(db, "households", householdId, "trips"));
    const supermarketName = input.supermarketName
      ? clampStr(input.supermarketName.trim(), MAX_SUPERMARKET_NAME_LEN)
      : "";

    const trip: ShoppingTrip = {
      id: tripRef.id,
      ...(supermarketName ? { supermarketName } : {}),
      status: "active",
      startedAt: now,
      totalAmount: 0,
      itemCount: 0,
      createdBy: input.createdBy,
      updatedAt: now,
    };

    const { id: _ignoredId, ...payload } = trip;
    await commitOfflineSafe(
      setDoc(tripRef, stripUndefined(payload as Record<string, unknown>))
    );
    return trip;
  },

  async updateTrip(
    householdId: string,
    tripId: string,
    updates: UpdateTripInput
  ): Promise<ShoppingTrip> {
    const db = requireDb();
    const now = new Date().toISOString();
    const tripRef = doc(db, "households", householdId, "trips", tripId);

    const existingSnap = await getDoc(tripRef);
    if (!existingSnap.exists()) {
      throw new Error(`Compra não encontrada (${tripId}).`);
    }

    const existingTrip: ShoppingTrip = {
      ...(existingSnap.data() as Omit<ShoppingTrip, "id">),
      id: existingSnap.id,
    };

    const updatedTrip: ShoppingTrip = {
      ...existingTrip,
      ...updates,
      updatedAt: now,
    };

    const updatePayload: Record<string, unknown> = {
      ...stripUndefined(updates as Record<string, unknown>),
      updatedAt: now,
    };

    if (updates.supermarketName !== undefined) {
      const trimmed = clampStr(
        updates.supermarketName.trim(),
        MAX_SUPERMARKET_NAME_LEN
      );
      if (trimmed) {
        updatedTrip.supermarketName = trimmed;
        updatePayload.supermarketName = trimmed;
      } else {
        delete updatedTrip.supermarketName;
        updatePayload.supermarketName = deleteField();
      }
    }

    const queue = new BatchQueue();

    if (
      updatedTrip.status === "completed" &&
      updates.supermarketName !== undefined
    ) {
      const itemsSnap = await getDocs(
        collection(db, "households", householdId, "trips", tripId, "items")
      );
      const mutationsByProduct = new Map<string, PendingProductMutation>();

      for (const itemDoc of itemsSnap.docs) {
        const item: ShoppingItem = {
          ...(itemDoc.data() as Omit<ShoppingItem, "id">),
          id: itemDoc.id,
        };
        const entry = itemToPriceHistoryEntry(item, updatedTrip);
        const existingMut = mutationsByProduct.get(item.canonicalKey);
        if (existingMut) {
          existingMut.upserts.push(entry);
        } else {
          mutationsByProduct.set(item.canonicalKey, {
            upserts: [entry],
            deletes: [],
            canonicalNameHint: item.canonicalName,
            normalizedUnitHint: item.normalizedUnit,
          });
        }
      }

      for (const [key, mutation] of mutationsByProduct.entries()) {
        await stageProductSummaryRecompute(db, queue, householdId, key, mutation);
      }
    }

    queue.update(tripRef, updatePayload);
    await queue.commitAll(db);
    return updatedTrip;
  },

  subscribeTripItems(
    householdId: string,
    tripId: string,
    onChange: (items: ShoppingItem[]) => void,
    onError?: (error: Error) => void
  ): Unsubscribe {
    const db = requireDb();
    const itemsQuery = query(
      collection(db, "households", householdId, "trips", tripId, "items"),
      orderBy("createdAt", "asc")
    );
    return onSnapshot(
      itemsQuery,
      (snap) => {
        const items: ShoppingItem[] = snap.docs.map((docSnap) => ({
          ...(docSnap.data() as Omit<ShoppingItem, "id">),
          id: docSnap.id,
        }));
        onChange(items);
      },
      (error) => {
        console.error("Firestore subscribeTripItems error:", error);
        onError?.(error);
      }
    );
  },

  async addItem(
    householdId: string,
    tripId: string,
    input: AddItemInput
  ): Promise<ShoppingItem> {
    const db = requireDb();
    const now = new Date().toISOString();
    const tripRef = doc(db, "households", householdId, "trips", tripId);
    const itemsCollection = collection(
      db,
      "households",
      householdId,
      "trips",
      tripId,
      "items"
    );
    const itemRef = input.id
      ? doc(itemsCollection, input.id)
      : doc(itemsCollection);

    const tripSnap = await getDoc(tripRef);

    const trimmedName = clampStr(input.name.trim(), MAX_NAME_LEN);
    const canonicalName = clampStr(
      (input.canonicalName ?? trimmedName).trim(),
      MAX_CANONICAL_NAME_LEN
    );
    const canonicalKey = clampStr(
      input.canonicalKey?.trim() || slugifyCanonicalKey(canonicalName) || "item",
      MAX_CANONICAL_KEY_LEN
    );
    const trimmedBrand = input.brand
      ? clampStr(input.brand.trim(), MAX_BRAND_LEN)
      : "";
    const clampedTranscript = input.rawTranscript
      ? clampStr(input.rawTranscript, MAX_RAW_TRANSCRIPT_LEN)
      : "";

    const prices = resolveItemPrices(
      input.quantity,
      input.unit,
      input.unitPrice,
      input.totalPrice
    );

    const item: ShoppingItem = {
      id: itemRef.id,
      name: trimmedName,
      canonicalKey,
      canonicalName,
      ...(trimmedBrand ? { brand: trimmedBrand } : {}),
      quantity: prices.quantity,
      unit: input.unit,
      unitPrice: prices.unitPrice,
      normalizedUnitPrice:
        input.normalizedUnitPrice ?? prices.normalizedUnitPrice,
      normalizedUnit: input.normalizedUnit ?? prices.normalizedUnit,
      totalPrice: prices.totalPrice,
      inputMethod: input.inputMethod,
      ...(clampedTranscript ? { rawTranscript: clampedTranscript } : {}),
      createdBy: input.createdBy,
      createdAt: now,
      updatedAt: now,
    };

    const batch = writeBatch(db);
    const { id: _ignoredId, ...payload } = item;
    batch.set(itemRef, stripUndefined(payload as Record<string, unknown>));
    batch.update(tripRef, {
      totalAmount: increment(prices.totalPrice),
      itemCount: increment(1),
      updatedAt: now,
    });

    if (tripSnap.exists()) {
      const trip: ShoppingTrip = {
        ...(tripSnap.data() as Omit<ShoppingTrip, "id">),
        id: tripSnap.id,
      };
      if (trip.status === "completed") {
        const entry = itemToPriceHistoryEntry(item, trip);
        await stageProductSummaryRecompute(
          db,
          batch,
          householdId,
          item.canonicalKey,
          {
            upserts: [entry],
            deletes: [],
            canonicalNameHint: item.canonicalName,
            normalizedUnitHint: item.normalizedUnit,
          }
        );
      }
    }

    await commitOfflineSafe(batch.commit());
    return item;
  },

  async updateItem(
    householdId: string,
    tripId: string,
    itemId: string,
    updates: UpdateItemInput
  ): Promise<ShoppingItem> {
    const db = requireDb();
    const tripRef = doc(db, "households", householdId, "trips", tripId);
    const itemsCollection = collection(
      db,
      "households",
      householdId,
      "trips",
      tripId,
      "items"
    );
    const itemRef = doc(itemsCollection, itemId);

    const [tripSnap, existingSnap] = await Promise.all([
      getDoc(tripRef),
      getDoc(itemRef),
    ]);

    if (!existingSnap.exists()) {
      throw new Error(`Item não encontrado (${itemId}).`);
    }

    const existing: ShoppingItem = {
      ...(existingSnap.data() as Omit<ShoppingItem, "id">),
      id: existingSnap.id,
    };

    const now = new Date().toISOString();
    const nextName =
      updates.name !== undefined
        ? clampStr(updates.name.trim(), MAX_NAME_LEN)
        : existing.name;
    const nextCanonicalName =
      updates.canonicalName !== undefined
        ? clampStr(updates.canonicalName.trim(), MAX_CANONICAL_NAME_LEN)
        : updates.name !== undefined && existing.canonicalName === existing.name
          ? clampStr(nextName, MAX_CANONICAL_NAME_LEN)
          : existing.canonicalName;
    const nextCanonicalKey =
      updates.canonicalKey !== undefined
        ? clampStr(
            updates.canonicalKey.trim() ||
              slugifyCanonicalKey(nextCanonicalName) ||
              "item",
            MAX_CANONICAL_KEY_LEN
          )
        : updates.canonicalName !== undefined ||
            (updates.name !== undefined &&
              existing.canonicalName === existing.name)
          ? clampStr(
              slugifyCanonicalKey(nextCanonicalName) || "item",
              MAX_CANONICAL_KEY_LEN
            )
          : existing.canonicalKey;

    const rawQuantity = updates.quantity ?? existing.quantity;
    const nextQuantity =
      Number.isFinite(rawQuantity) && rawQuantity > 0 ? rawQuantity : 1;
    const nextUnit = updates.unit ?? existing.unit;

    let nextUnitPrice = updates.unitPrice ?? existing.unitPrice;
    let nextTotalPrice: number | undefined;
    if (updates.totalPrice !== undefined) {
      nextTotalPrice = updates.totalPrice;
      if (updates.unitPrice === undefined && nextQuantity > 0) {
        nextUnitPrice = roundCurrency(updates.totalPrice / nextQuantity);
      }
    } else if (updates.unitPrice !== undefined || updates.quantity !== undefined) {
      nextTotalPrice = roundCurrency(nextQuantity * nextUnitPrice);
    } else {
      nextTotalPrice = existing.totalPrice;
    }

    const prices = resolveItemPrices(
      nextQuantity,
      nextUnit,
      nextUnitPrice,
      nextTotalPrice
    );

    const updatedItem: ShoppingItem = {
      ...existing,
      name: nextName,
      canonicalKey: nextCanonicalKey,
      canonicalName: nextCanonicalName,
      quantity: prices.quantity,
      unit: nextUnit,
      unitPrice: prices.unitPrice,
      totalPrice: prices.totalPrice,
      normalizedUnitPrice:
        updates.normalizedUnitPrice ?? prices.normalizedUnitPrice,
      normalizedUnit: updates.normalizedUnit ?? prices.normalizedUnit,
      updatedAt: now,
    };

    if (updates.brand !== undefined) {
      const trimmedBrand = clampStr(updates.brand.trim(), MAX_BRAND_LEN);
      if (trimmedBrand) {
        updatedItem.brand = trimmedBrand;
      } else {
        delete updatedItem.brand;
      }
    }

    const existingTotal = Number.isFinite(existing.totalPrice)
      ? existing.totalPrice
      : 0;
    const deltaTotal = roundCurrency(prices.totalPrice - existingTotal);

    const batch = writeBatch(db);
    const { id: _ignoredId, ...payload } = updatedItem;
    batch.set(itemRef, stripUndefined(payload as Record<string, unknown>));
    batch.update(tripRef, {
      totalAmount: increment(deltaTotal),
      updatedAt: now,
    });

    if (tripSnap.exists()) {
      const trip: ShoppingTrip = {
        ...(tripSnap.data() as Omit<ShoppingTrip, "id">),
        id: tripSnap.id,
      };
      if (trip.status === "completed") {
        const entryId = buildPriceHistoryEntryId(tripId, itemId);
        const entry = itemToPriceHistoryEntry(updatedItem, trip);

        if (existing.canonicalKey !== updatedItem.canonicalKey) {
          await stageProductSummaryRecompute(
            db,
            batch,
            householdId,
            existing.canonicalKey,
            {
              upserts: [],
              deletes: [entryId],
            }
          );
        }

        await stageProductSummaryRecompute(
          db,
          batch,
          householdId,
          updatedItem.canonicalKey,
          {
            upserts: [entry],
            deletes: [],
            canonicalNameHint: updatedItem.canonicalName,
            normalizedUnitHint: updatedItem.normalizedUnit,
          }
        );
      }
    }

    await commitOfflineSafe(batch.commit());
    return updatedItem;
  },

  async deleteItem(
    householdId: string,
    tripId: string,
    itemId: string
  ): Promise<void> {
    const db = requireDb();
    const tripRef = doc(db, "households", householdId, "trips", tripId);
    const itemsCollection = collection(
      db,
      "households",
      householdId,
      "trips",
      tripId,
      "items"
    );
    const itemRef = doc(itemsCollection, itemId);

    const [tripSnap, existingSnap] = await Promise.all([
      getDoc(tripRef),
      getDoc(itemRef),
    ]);

    if (!existingSnap.exists()) {
      return;
    }

    const existing = existingSnap.data() as ShoppingItem;
    const now = new Date().toISOString();
    const existingTotal = Number.isFinite(existing.totalPrice)
      ? existing.totalPrice
      : 0;

    const batch = writeBatch(db);
    batch.delete(itemRef);
    batch.update(tripRef, {
      totalAmount: increment(-existingTotal),
      itemCount: increment(-1),
      updatedAt: now,
    });

    if (
      tripSnap.exists() &&
      (tripSnap.data() as ShoppingTrip).status === "completed"
    ) {
      const entryId = buildPriceHistoryEntryId(tripId, itemId);
      await stageProductSummaryRecompute(
        db,
        batch,
        householdId,
        existing.canonicalKey,
        {
          upserts: [],
          deletes: [entryId],
        }
      );
    }

    await commitOfflineSafe(batch.commit());
  },

  async deleteTrip(householdId: string, tripId: string): Promise<void> {
    const db = requireDb();
    const tripRef = doc(db, "households", householdId, "trips", tripId);
    const itemsCollection = collection(
      db,
      "households",
      householdId,
      "trips",
      tripId,
      "items"
    );

    const [tripSnap, itemsSnap] = await Promise.all([
      getDoc(tripRef),
      getDocs(itemsCollection),
    ]);

    if (!tripSnap.exists()) {
      return;
    }

    const existingTrip = tripSnap.data() as Omit<ShoppingTrip, "id">;
    if (existingTrip.status !== "active") {
      throw new Error("Apenas compras em andamento podem ser excluídas.");
    }

    // Firestore batch limit is 500 ops; chunk item deletes cleanly and delete trip in final batch
    const BATCH_LIMIT = 450;
    const itemDocs = itemsSnap.docs;

    for (let i = 0; i < itemDocs.length; i += BATCH_LIMIT) {
      const chunk = itemDocs.slice(i, i + BATCH_LIMIT);
      const isLastChunk = i + BATCH_LIMIT >= itemDocs.length;
      const batch = writeBatch(db);
      for (const itemDoc of chunk) {
        batch.delete(itemDoc.ref);
      }
      if (isLastChunk) {
        batch.delete(tripRef);
      }
      await commitOfflineSafe(batch.commit());
    }

    if (itemDocs.length === 0) {
      const batch = writeBatch(db);
      batch.delete(tripRef);
      await commitOfflineSafe(batch.commit());
    }
  },

  async completeTrip(
    householdId: string,
    tripId: string
  ): Promise<ShoppingTrip> {
    const db = requireDb();
    const tripRef = doc(db, "households", householdId, "trips", tripId);
    const itemsCollection = collection(
      db,
      "households",
      householdId,
      "trips",
      tripId,
      "items"
    );

    const [tripSnap, itemsSnap] = await Promise.all([
      getDoc(tripRef),
      getDocs(itemsCollection),
    ]);

    if (!tripSnap.exists()) {
      throw new Error(`Compra não encontrada (${tripId}).`);
    }

    const existingTrip: ShoppingTrip = {
      ...(tripSnap.data() as Omit<ShoppingTrip, "id">),
      id: tripSnap.id,
    };

    const now = new Date().toISOString();
    const completedAt = existingTrip.completedAt ?? now;

    let totalAmount = 0;
    const items: ShoppingItem[] = itemsSnap.docs.map((itemDoc) => {
      const item: ShoppingItem = {
        ...(itemDoc.data() as Omit<ShoppingItem, "id">),
        id: itemDoc.id,
      };
      if (Number.isFinite(item.totalPrice)) {
        totalAmount += item.totalPrice;
      }
      return item;
    });
    totalAmount = roundCurrency(totalAmount);

    const completedTrip: ShoppingTrip = {
      ...existingTrip,
      totalAmount,
      itemCount: items.length,
      status: "completed",
      completedAt,
      updatedAt: now,
    };

    const queue = new BatchQueue();

    const mutationsByProduct = new Map<string, PendingProductMutation>();
    for (const item of items) {
      const entry = itemToPriceHistoryEntry(item, completedTrip);
      const existingMut = mutationsByProduct.get(item.canonicalKey);
      if (existingMut) {
        existingMut.upserts.push(entry);
      } else {
        mutationsByProduct.set(item.canonicalKey, {
          upserts: [entry],
          deletes: [],
          canonicalNameHint: item.canonicalName,
          normalizedUnitHint: item.normalizedUnit,
        });
      }
    }

    for (const [key, mutation] of mutationsByProduct.entries()) {
      await stageProductSummaryRecompute(db, queue, householdId, key, mutation);
    }

    // Place final trip completion update in the last chunk (I6)
    queue.update(tripRef, {
      totalAmount,
      itemCount: items.length,
      status: "completed",
      completedAt,
      updatedAt: now,
    });

    await queue.commitAll(db);
    return completedTrip;
  },

  subscribeProducts(
    householdId: string,
    onChange: (products: ProductSummary[]) => void,
    onError?: (error: Error) => void
  ): Unsubscribe {
    const db = requireDb();
    const productsQuery = query(
      collection(db, "households", householdId, "products"),
      orderBy("totalSpent", "desc")
    );
    return onSnapshot(
      productsQuery,
      (snap) => {
        const products: ProductSummary[] = snap.docs.map((docSnap) => ({
          ...(docSnap.data() as Omit<ProductSummary, "canonicalKey">),
          canonicalKey: docSnap.id,
        }));
        onChange(products);
      },
      (error) => {
        console.error("Firestore subscribeProducts error:", error);
        onError?.(error);
      }
    );
  },

  async getProductPriceHistory(
    householdId: string,
    canonicalKey: string
  ): Promise<PriceHistoryEntry[]> {
    const db = requireDb();
    const historyQuery = query(
      collection(
        db,
        "households",
        householdId,
        "products",
        canonicalKey,
        "priceHistory"
      ),
      orderBy("date", "asc")
    );
    const snap = await getDocs(historyQuery);
    return snap.docs.map((docSnap) => ({
      ...(docSnap.data() as Omit<PriceHistoryEntry, "id">),
      id: docSnap.id,
    }));
  },
};
