import {
  arrayUnion,
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  orderBy,
  query,
  setDoc,
  updateDoc,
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

function roundCurrency(value: number): number {
  return Math.round(value * 100) / 100;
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

function resolveItemPrices(
  quantity: number,
  unit: UnitType,
  unitPrice: number,
  totalPrice?: number
): {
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

  if (typeof totalPrice === "number" && Number.isFinite(totalPrice) && totalPrice >= 0) {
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
    unitPrice: resolvedUnitPrice,
    totalPrice: resolvedTotal,
    normalizedUnitPrice,
    normalizedUnit,
  };
}

async function recomputeTripTotalsInFirestore(
  db: Firestore,
  householdId: string,
  tripId: string,
  updatedAt: string
): Promise<{ totalAmount: number; itemCount: number }> {
  const itemsRef = collection(
    db,
    "households",
    householdId,
    "trips",
    tripId,
    "items"
  );
  const itemsSnap = await getDocs(itemsRef);
  let totalAmount = 0;
  itemsSnap.forEach((docSnap) => {
    const data = docSnap.data() as ShoppingItem;
    if (Number.isFinite(data.totalPrice)) {
      totalAmount += data.totalPrice;
    }
  });
  totalAmount = roundCurrency(totalAmount);
  const itemCount = itemsSnap.size;

  const tripRef = doc(db, "households", householdId, "trips", tripId);
  await updateDoc(tripRef, {
    totalAmount,
    itemCount,
    updatedAt,
  });

  return { totalAmount, itemCount };
}

async function recomputeProductSummaryInFirestore(
  db: Firestore,
  householdId: string,
  canonicalKey: string,
  canonicalNameHint?: string,
  normalizedUnitHint?: ProductSummary["normalizedUnit"]
): Promise<void> {
  const productRef = doc(db, "households", householdId, "products", canonicalKey);
  const historyRef = collection(
    db,
    "households",
    householdId,
    "products",
    canonicalKey,
    "priceHistory"
  );

  const historySnap = await getDocs(historyRef);
  const entries: PriceHistoryEntry[] = historySnap.docs.map((docSnap) => ({
    ...(docSnap.data() as Omit<PriceHistoryEntry, "id">),
    id: docSnap.id,
  }));

  if (entries.length === 0) {
    await deleteDoc(productRef);
    return;
  }

  let canonicalName = canonicalNameHint;
  let normalizedUnit = normalizedUnitHint;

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
    canonicalName ?? entries[0].itemName,
    normalizedUnit ?? entries[0].normalizedUnit,
    entries
  );

  if (!summary) {
    await deleteDoc(productRef);
    return;
  }

  await setDoc(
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
    await setDoc(householdRef, householdPayload);

    const inviteRef = doc(db, "inviteCodes", inviteCode);
    await setDoc(inviteRef, {
      householdId: household.id,
      createdBy: user.uid,
      createdAt: now,
    });

    const userProfile: UserProfile = {
      uid: user.uid,
      displayName: user.displayName,
      email: user.email,
      ...(user.photoURL ? { photoURL: user.photoURL } : {}),
      activeHouseholdId: household.id,
      householdIds: [household.id],
    };

    await setDoc(
      userRef,
      stripUndefined(userProfile as unknown as Record<string, unknown>),
      { merge: true }
    );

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
      updatedAt: now,
    });

    const userRef = doc(db, "users", user.uid);
    await setDoc(
      userRef,
      stripUndefined({
        uid: user.uid,
        displayName: user.displayName,
        email: user.email,
        photoURL: user.photoURL,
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

  subscribeHousehold(
    householdId: string,
    onChange: (household: Household | null) => void
  ): Unsubscribe {
    const db = requireDb();
    const householdRef = doc(db, "households", householdId);
    return onSnapshot(householdRef, (snap) => {
      if (!snap.exists()) {
        onChange(null);
        return;
      }
      onChange({
        ...(snap.data() as Omit<Household, "id">),
        id: snap.id,
      });
    });
  },

  subscribeTrips(
    householdId: string,
    onChange: (trips: ShoppingTrip[]) => void
  ): Unsubscribe {
    const db = requireDb();
    const tripsQuery = query(
      collection(db, "households", householdId, "trips"),
      orderBy("startedAt", "desc")
    );
    return onSnapshot(tripsQuery, (snap) => {
      const trips: ShoppingTrip[] = snap.docs.map((docSnap) => ({
        ...(docSnap.data() as Omit<ShoppingTrip, "id">),
        id: docSnap.id,
      }));
      onChange(trips);
    });
  },

  async createTrip(
    householdId: string,
    input: CreateTripInput
  ): Promise<ShoppingTrip> {
    const db = requireDb();
    const now = new Date().toISOString();
    const tripRef = doc(collection(db, "households", householdId, "trips"));

    const trip: ShoppingTrip = {
      id: tripRef.id,
      ...(input.supermarketName?.trim()
        ? { supermarketName: input.supermarketName.trim() }
        : {}),
      status: "active",
      startedAt: now,
      totalAmount: 0,
      itemCount: 0,
      createdBy: input.createdBy,
      updatedAt: now,
    };

    const { id: _ignoredId, ...payload } = trip;
    await setDoc(tripRef, stripUndefined(payload as Record<string, unknown>));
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

    const payload: Record<string, unknown> = {
      ...stripUndefined(updates as Record<string, unknown>),
      updatedAt: now,
    };

    if (updates.supermarketName !== undefined) {
      const trimmed = updates.supermarketName.trim();
      payload.supermarketName = trimmed ? trimmed : deleteField();
    }

    await updateDoc(tripRef, payload);

    const updatedSnap = await getDoc(tripRef);
    if (!updatedSnap.exists()) {
      throw new Error(`Compra não encontrada (${tripId}).`);
    }

    const updatedTrip: ShoppingTrip = {
      ...(updatedSnap.data() as Omit<ShoppingTrip, "id">),
      id: updatedSnap.id,
    };

    if (
      updatedTrip.status === "completed" &&
      updates.supermarketName !== undefined
    ) {
      const itemsSnap = await getDocs(
        collection(db, "households", householdId, "trips", tripId, "items")
      );
      const affectedKeys = new Set<string>();
      for (const itemDoc of itemsSnap.docs) {
        const item: ShoppingItem = {
          ...(itemDoc.data() as Omit<ShoppingItem, "id">),
          id: itemDoc.id,
        };
        const entry = itemToPriceHistoryEntry(item, updatedTrip);
        const { id: entryId, ...entryPayload } = entry;
        await setDoc(
          doc(
            db,
            "households",
            householdId,
            "products",
            item.canonicalKey,
            "priceHistory",
            entryId
          ),
          stripUndefined(entryPayload as Record<string, unknown>)
        );
        affectedKeys.add(item.canonicalKey);
      }

      for (const key of affectedKeys) {
        await recomputeProductSummaryInFirestore(db, householdId, key);
      }
    }

    return updatedTrip;
  },

  subscribeTripItems(
    householdId: string,
    tripId: string,
    onChange: (items: ShoppingItem[]) => void
  ): Unsubscribe {
    const db = requireDb();
    const itemsQuery = query(
      collection(db, "households", householdId, "trips", tripId, "items"),
      orderBy("createdAt", "asc")
    );
    return onSnapshot(itemsQuery, (snap) => {
      const items: ShoppingItem[] = snap.docs.map((docSnap) => ({
        ...(docSnap.data() as Omit<ShoppingItem, "id">),
        id: docSnap.id,
      }));
      onChange(items);
    });
  },

  async addItem(
    householdId: string,
    tripId: string,
    input: AddItemInput
  ): Promise<ShoppingItem> {
    const db = requireDb();
    const now = new Date().toISOString();
    const itemsCollection = collection(
      db,
      "households",
      householdId,
      "trips",
      tripId,
      "items"
    );
    const itemRef = input.id ? doc(itemsCollection, input.id) : doc(itemsCollection);

    const trimmedName = input.name.trim();
    const canonicalName = (input.canonicalName ?? trimmedName).trim();
    const canonicalKey =
      input.canonicalKey?.trim() || slugifyCanonicalKey(canonicalName);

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
      ...(input.brand?.trim() ? { brand: input.brand.trim() } : {}),
      quantity: input.quantity,
      unit: input.unit,
      unitPrice: prices.unitPrice,
      normalizedUnitPrice:
        input.normalizedUnitPrice ?? prices.normalizedUnitPrice,
      normalizedUnit: input.normalizedUnit ?? prices.normalizedUnit,
      totalPrice: prices.totalPrice,
      inputMethod: input.inputMethod,
      ...(input.rawTranscript ? { rawTranscript: input.rawTranscript } : {}),
      createdBy: input.createdBy,
      createdAt: now,
      updatedAt: now,
    };

    const { id: _ignoredId, ...payload } = item;
    await setDoc(itemRef, stripUndefined(payload as Record<string, unknown>));
    await recomputeTripTotalsInFirestore(db, householdId, tripId, now);

    const tripSnap = await getDoc(
      doc(db, "households", householdId, "trips", tripId)
    );
    if (tripSnap.exists()) {
      const trip: ShoppingTrip = {
        ...(tripSnap.data() as Omit<ShoppingTrip, "id">),
        id: tripSnap.id,
      };
      if (trip.status === "completed") {
        const entry = itemToPriceHistoryEntry(item, trip);
        const { id: entryId, ...entryPayload } = entry;
        await setDoc(
          doc(
            db,
            "households",
            householdId,
            "products",
            item.canonicalKey,
            "priceHistory",
            entryId
          ),
          stripUndefined(entryPayload as Record<string, unknown>)
        );
        await recomputeProductSummaryInFirestore(
          db,
          householdId,
          item.canonicalKey,
          item.canonicalName,
          item.normalizedUnit
        );
      }
    }

    return item;
  },

  async updateItem(
    householdId: string,
    tripId: string,
    itemId: string,
    updates: UpdateItemInput
  ): Promise<ShoppingItem> {
    const db = requireDb();
    const itemRef = doc(
      db,
      "households",
      householdId,
      "trips",
      tripId,
      "items",
      itemId
    );
    const existingSnap = await getDoc(itemRef);
    if (!existingSnap.exists()) {
      throw new Error(`Item não encontrado (${itemId}).`);
    }

    const existing: ShoppingItem = {
      ...(existingSnap.data() as Omit<ShoppingItem, "id">),
      id: existingSnap.id,
    };

    const now = new Date().toISOString();
    const nextName =
      updates.name !== undefined ? updates.name.trim() : existing.name;
    const nextCanonicalName =
      updates.canonicalName !== undefined
        ? updates.canonicalName.trim()
        : updates.name !== undefined && existing.canonicalName === existing.name
          ? nextName
          : existing.canonicalName;
    const nextCanonicalKey =
      updates.canonicalKey !== undefined
        ? updates.canonicalKey.trim()
        : updates.canonicalName !== undefined ||
            (updates.name !== undefined &&
              existing.canonicalName === existing.name)
          ? slugifyCanonicalKey(nextCanonicalName)
          : existing.canonicalKey;

    const nextQuantity = updates.quantity ?? existing.quantity;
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
      quantity: nextQuantity,
      unit: nextUnit,
      unitPrice: prices.unitPrice,
      totalPrice: prices.totalPrice,
      normalizedUnitPrice:
        updates.normalizedUnitPrice ?? prices.normalizedUnitPrice,
      normalizedUnit: updates.normalizedUnit ?? prices.normalizedUnit,
      updatedAt: now,
    };

    if (updates.brand !== undefined) {
      const trimmedBrand = updates.brand.trim();
      if (trimmedBrand) {
        updatedItem.brand = trimmedBrand;
      } else {
        delete updatedItem.brand;
      }
    }

    const { id: _ignoredId, ...payload } = updatedItem;
    await setDoc(itemRef, stripUndefined(payload as Record<string, unknown>));
    await recomputeTripTotalsInFirestore(db, householdId, tripId, now);

    const tripSnap = await getDoc(
      doc(db, "households", householdId, "trips", tripId)
    );
    if (tripSnap.exists()) {
      const trip: ShoppingTrip = {
        ...(tripSnap.data() as Omit<ShoppingTrip, "id">),
        id: tripSnap.id,
      };
      if (trip.status === "completed") {
        const entryId = buildPriceHistoryEntryId(tripId, itemId);

        if (existing.canonicalKey !== updatedItem.canonicalKey) {
          await deleteDoc(
            doc(
              db,
              "households",
              householdId,
              "products",
              existing.canonicalKey,
              "priceHistory",
              entryId
            )
          );
          await recomputeProductSummaryInFirestore(
            db,
            householdId,
            existing.canonicalKey
          );
        }

        const entry = itemToPriceHistoryEntry(updatedItem, trip);
        const { id: _eId, ...entryPayload } = entry;
        await setDoc(
          doc(
            db,
            "households",
            householdId,
            "products",
            updatedItem.canonicalKey,
            "priceHistory",
            entryId
          ),
          stripUndefined(entryPayload as Record<string, unknown>)
        );
        await recomputeProductSummaryInFirestore(
          db,
          householdId,
          updatedItem.canonicalKey,
          updatedItem.canonicalName,
          updatedItem.normalizedUnit
        );
      }
    }

    return updatedItem;
  },

  async deleteItem(
    householdId: string,
    tripId: string,
    itemId: string
  ): Promise<void> {
    const db = requireDb();
    const itemRef = doc(
      db,
      "households",
      householdId,
      "trips",
      tripId,
      "items",
      itemId
    );
    const existingSnap = await getDoc(itemRef);
    if (!existingSnap.exists()) {
      return;
    }

    const existing = existingSnap.data() as ShoppingItem;
    const now = new Date().toISOString();

    await deleteDoc(itemRef);
    await recomputeTripTotalsInFirestore(db, householdId, tripId, now);

    const tripSnap = await getDoc(
      doc(db, "households", householdId, "trips", tripId)
    );
    if (tripSnap.exists() && (tripSnap.data() as ShoppingTrip).status === "completed") {
      const entryId = buildPriceHistoryEntryId(tripId, itemId);
      await deleteDoc(
        doc(
          db,
          "households",
          householdId,
          "products",
          existing.canonicalKey,
          "priceHistory",
          entryId
        )
      );
      await recomputeProductSummaryInFirestore(
        db,
        householdId,
        existing.canonicalKey
      );
    }
  },

  async completeTrip(
    householdId: string,
    tripId: string
  ): Promise<ShoppingTrip> {
    const db = requireDb();
    const tripRef = doc(db, "households", householdId, "trips", tripId);
    const tripSnap = await getDoc(tripRef);
    if (!tripSnap.exists()) {
      throw new Error(`Compra não encontrada (${tripId}).`);
    }

    const existingTrip: ShoppingTrip = {
      ...(tripSnap.data() as Omit<ShoppingTrip, "id">),
      id: tripSnap.id,
    };

    const now = new Date().toISOString();
    const totals = await recomputeTripTotalsInFirestore(
      db,
      householdId,
      tripId,
      now
    );

    const completedAt = existingTrip.completedAt ?? now;
    await updateDoc(tripRef, {
      status: "completed",
      completedAt,
      updatedAt: now,
    });

    const completedTrip: ShoppingTrip = {
      ...existingTrip,
      ...totals,
      status: "completed",
      completedAt,
      updatedAt: now,
    };

    const itemsSnap = await getDocs(
      collection(db, "households", householdId, "trips", tripId, "items")
    );
    const affectedProducts = new Map<
      string,
      { canonicalName: string; normalizedUnit: ProductSummary["normalizedUnit"] }
    >();

    for (const itemDoc of itemsSnap.docs) {
      const item: ShoppingItem = {
        ...(itemDoc.data() as Omit<ShoppingItem, "id">),
        id: itemDoc.id,
      };
      const entry = itemToPriceHistoryEntry(item, completedTrip);
      const { id: entryId, ...entryPayload } = entry;
      await setDoc(
        doc(
          db,
          "households",
          householdId,
          "products",
          item.canonicalKey,
          "priceHistory",
          entryId
        ),
        stripUndefined(entryPayload as Record<string, unknown>)
      );
      affectedProducts.set(item.canonicalKey, {
        canonicalName: item.canonicalName,
        normalizedUnit: item.normalizedUnit,
      });
    }

    for (const [key, meta] of affectedProducts.entries()) {
      await recomputeProductSummaryInFirestore(
        db,
        householdId,
        key,
        meta.canonicalName,
        meta.normalizedUnit
      );
    }

    return completedTrip;
  },

  subscribeProducts(
    householdId: string,
    onChange: (products: ProductSummary[]) => void
  ): Unsubscribe {
    const db = requireDb();
    const productsQuery = query(
      collection(db, "households", householdId, "products"),
      orderBy("totalSpent", "desc")
    );
    return onSnapshot(productsQuery, (snap) => {
      const products: ProductSummary[] = snap.docs.map((docSnap) => ({
        ...(docSnap.data() as Omit<ProductSummary, "canonicalKey">),
        canonicalKey: docSnap.id,
      }));
      onChange(products);
    });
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
