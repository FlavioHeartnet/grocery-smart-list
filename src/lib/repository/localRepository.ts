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

interface LocalHouseholdData {
  household: Household;
  trips: Record<string, ShoppingTrip>;
  itemsByTrip: Record<string, Record<string, ShoppingItem>>;
  products: Record<string, ProductSummary>;
  priceHistoryByProduct: Record<string, Record<string, PriceHistoryEntry>>;
}

interface LocalDbState {
  users: Record<string, UserProfile>;
  households: Record<string, LocalHouseholdData>;
  inviteCodes: Record<string, string>; // normalizedCode -> householdId
}

const DEFAULT_STORAGE_KEY = "grocery-smart-list:local-db:v1";
const INVITE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

const MAX_NAME_LEN = 200;
const MAX_CANONICAL_NAME_LEN = 200;
const MAX_BRAND_LEN = 100;
const MAX_RAW_TRANSCRIPT_LEN = 500;
const MAX_SUPERMARKET_NAME_LEN = 120;

function roundCurrency(value: number): number {
  return Math.round(value * 100) / 100;
}

function clampStr(s: string, maxLen: number): string {
  return s.length > maxLen ? s.slice(0, maxLen) : s;
}

function generateId(prefix: string): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `${prefix}_${crypto.randomUUID().slice(0, 12)}`;
  }
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

function generateInviteCode(existing: Record<string, string>): string {
  for (let attempt = 0; attempt < 20; attempt += 1) {
    let code = "";
    for (let i = 0; i < 6; i += 1) {
      const idx = Math.floor(Math.random() * INVITE_ALPHABET.length);
      code += INVITE_ALPHABET[idx];
    }
    if (!existing[code]) {
      return code;
    }
  }
  return `G${Date.now().toString(36).toUpperCase().slice(-5)}`;
}

function createEmptyState(): LocalDbState {
  return {
    users: {},
    households: {},
    inviteCodes: {},
  };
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
    quantity: safeQuantity,
    unitPrice: resolvedUnitPrice,
    totalPrice: resolvedTotal,
    normalizedUnitPrice,
    normalizedUnit,
  };
}

export function createLocalRepository(
  storageKey: string = DEFAULT_STORAGE_KEY
): GroceryRepository {
  let memoryState: LocalDbState | null = null;

  const householdListeners = new Map<
    string,
    Set<(household: Household | null) => void>
  >();
  const tripsListeners = new Map<
    string,
    Set<(trips: ShoppingTrip[]) => void>
  >();
  const tripItemsListeners = new Map<
    string,
    Set<(items: ShoppingItem[]) => void>
  >();
  const productsListeners = new Map<
    string,
    Set<(products: ProductSummary[]) => void>
  >();

  function hasLocalStorage(): boolean {
    try {
      return typeof window !== "undefined" && Boolean(window.localStorage);
    } catch {
      return false;
    }
  }

  function loadState(): LocalDbState {
    if (memoryState) {
      return memoryState;
    }

    if (hasLocalStorage()) {
      try {
        const raw = window.localStorage.getItem(storageKey);
        if (raw) {
          const parsed = JSON.parse(raw) as LocalDbState;
          if (parsed && parsed.users && parsed.households && parsed.inviteCodes) {
            memoryState = parsed;
            return memoryState;
          }
        }
      } catch {
        // Ignore corrupted storage and reset cleanly
      }
    }

    memoryState = createEmptyState();
    return memoryState;
  }

  function persistState(state: LocalDbState): void {
    memoryState = state;
    if (hasLocalStorage()) {
      try {
        window.localStorage.setItem(storageKey, JSON.stringify(state));
      } catch {
        // Ignore quota errors in restricted browser modes
      }
    }
  }

  function getHouseholdData(
    state: LocalDbState,
    householdId: string
  ): LocalHouseholdData {
    const data = state.households[householdId];
    if (!data) {
      throw new Error(`Grupo doméstico não encontrado (${householdId}).`);
    }
    return data;
  }

  function sortedTrips(data: LocalHouseholdData): ShoppingTrip[] {
    return Object.values(data.trips).sort((a, b) =>
      b.startedAt.localeCompare(a.startedAt)
    );
  }

  function sortedItems(
    data: LocalHouseholdData,
    tripId: string
  ): ShoppingItem[] {
    const items = data.itemsByTrip[tripId] ?? {};
    return Object.values(items).sort((a, b) =>
      a.createdAt.localeCompare(b.createdAt)
    );
  }

  function sortedProducts(data: LocalHouseholdData): ProductSummary[] {
    return Object.values(data.products).sort(
      (a, b) => b.totalSpent - a.totalSpent
    );
  }

  function notifyHousehold(householdId: string): void {
    const state = loadState();
    const household = state.households[householdId]?.household ?? null;
    householdListeners.get(householdId)?.forEach((cb) => cb(household));
  }

  function notifyTrips(householdId: string): void {
    const state = loadState();
    const data = state.households[householdId];
    const trips = data ? sortedTrips(data) : [];
    tripsListeners.get(householdId)?.forEach((cb) => cb(trips));
  }

  function notifyTripItems(householdId: string, tripId: string): void {
    const state = loadState();
    const data = state.households[householdId];
    const items = data ? sortedItems(data, tripId) : [];
    tripItemsListeners
      .get(`${householdId}:${tripId}`)
      ?.forEach((cb) => cb(items));
  }

  function notifyProducts(householdId: string): void {
    const state = loadState();
    const data = state.households[householdId];
    const products = data ? sortedProducts(data) : [];
    productsListeners.get(householdId)?.forEach((cb) => cb(products));
  }

  function recalculateTripTotals(
    data: LocalHouseholdData,
    tripId: string,
    updatedAt: string
  ): ShoppingTrip {
    const trip = data.trips[tripId];
    if (!trip) {
      throw new Error(`Compra não encontrada (${tripId}).`);
    }

    const items = Object.values(data.itemsByTrip[tripId] ?? {});
    const totalAmount = roundCurrency(
      items.reduce((sum, item) => sum + item.totalPrice, 0)
    );

    const updatedTrip: ShoppingTrip = {
      ...trip,
      totalAmount,
      itemCount: items.length,
      updatedAt,
    };
    data.trips[tripId] = updatedTrip;
    return updatedTrip;
  }

  function recomputeProductInState(
    data: LocalHouseholdData,
    canonicalKey: string,
    canonicalNameHint?: string,
    normalizedUnitHint?: ProductSummary["normalizedUnit"]
  ): void {
    const historyMap = data.priceHistoryByProduct[canonicalKey] ?? {};
    const entries = Object.values(historyMap);
    const existingSummary = data.products[canonicalKey];

    if (entries.length === 0) {
      delete data.products[canonicalKey];
      delete data.priceHistoryByProduct[canonicalKey];
      return;
    }

    const canonicalName =
      canonicalNameHint ?? existingSummary?.canonicalName ?? entries[0].itemName;
    const normalizedUnit =
      normalizedUnitHint ??
      existingSummary?.normalizedUnit ??
      entries[0].normalizedUnit;

    const summary = recomputeProductSummary(
      canonicalKey,
      canonicalName,
      normalizedUnit,
      entries
    );

    if (summary) {
      data.products[canonicalKey] = summary;
    } else {
      delete data.products[canonicalKey];
    }
  }

  return {
    async ensureUserHousehold(
      user: EnsureHouseholdUserInput
    ): Promise<Household> {
      const state = loadState();
      const existingUser = state.users[user.uid];

      if (
        existingUser?.activeHouseholdId &&
        state.households[existingUser.activeHouseholdId]
      ) {
        return state.households[existingUser.activeHouseholdId].household;
      }

      const now = new Date().toISOString();
      const householdId = generateId("hh");
      const inviteCode = generateInviteCode(state.inviteCodes);

      const firstName = user.displayName.trim().split(/\s+/)[0] || "Minha";
      const household: Household = {
        id: householdId,
        name: `Casa de ${firstName}`,
        memberIds: [user.uid],
        inviteCode,
        createdAt: now,
        updatedAt: now,
      };

      state.households[householdId] = {
        household,
        trips: {},
        itemsByTrip: {},
        products: {},
        priceHistoryByProduct: {},
      };
      state.inviteCodes[inviteCode] = householdId;
      state.users[user.uid] = {
        uid: user.uid,
        displayName: user.displayName,
        email: user.email,
        ...(user.photoURL ? { photoURL: user.photoURL } : {}),
        activeHouseholdId: householdId,
        householdIds: [householdId],
      };

      persistState(state);
      notifyHousehold(householdId);
      return household;
    },

    async joinHouseholdByCode(
      user: EnsureHouseholdUserInput,
      inviteCode: string
    ): Promise<Household> {
      const state = loadState();
      const normalizedCode = inviteCode.trim().toUpperCase();
      const householdId = state.inviteCodes[normalizedCode];

      if (!householdId || !state.households[householdId]) {
        throw new Error("Código de convite inválido ou não encontrado.");
      }

      const data = state.households[householdId];
      const now = new Date().toISOString();

      if (!data.household.memberIds.includes(user.uid)) {
        data.household = {
          ...data.household,
          memberIds: [...data.household.memberIds, user.uid],
          updatedAt: now,
        };
      }

      const prevUser = state.users[user.uid];
      const householdIds = prevUser?.householdIds ?? [];
      state.users[user.uid] = {
        uid: user.uid,
        displayName: user.displayName,
        email: user.email,
        ...(user.photoURL ? { photoURL: user.photoURL } : {}),
        activeHouseholdId: householdId,
        householdIds: householdIds.includes(householdId)
          ? householdIds
          : [...householdIds, householdId],
      };

      persistState(state);
      notifyHousehold(householdId);
      return data.household;
    },

    async listUserHouseholds(userId: string): Promise<Household[]> {
      const state = loadState();
      const profile = state.users[userId];
      if (!profile) {
        return [];
      }

      const idSet = new Set<string>(profile.householdIds ?? []);
      if (profile.activeHouseholdId) {
        idSet.add(profile.activeHouseholdId);
      }

      const result: Household[] = [];
      for (const id of idSet) {
        const hh = state.households[id]?.household;
        if (hh && hh.memberIds.includes(userId)) {
          result.push(hh);
        }
      }
      return result;
    },

    async setActiveHousehold(
      user: EnsureHouseholdUserInput,
      householdId: string
    ): Promise<Household> {
      const state = loadState();
      const data = state.households[householdId];
      if (!data || !data.household.memberIds.includes(user.uid)) {
        throw new Error("Você não faz parte deste grupo doméstico.");
      }

      const prevUser = state.users[user.uid];
      const householdIds = prevUser?.householdIds ?? [];
      state.users[user.uid] = {
        uid: user.uid,
        displayName: user.displayName,
        email: user.email,
        ...(user.photoURL ? { photoURL: user.photoURL } : {}),
        activeHouseholdId: householdId,
        householdIds: householdIds.includes(householdId)
          ? householdIds
          : [...householdIds, householdId],
      };

      persistState(state);
      return data.household;
    },

    subscribeHousehold(
      householdId: string,
      onChange: (household: Household | null) => void
    ): Unsubscribe {
      let set = householdListeners.get(householdId);
      if (!set) {
        set = new Set();
        householdListeners.set(householdId, set);
      }
      set.add(onChange);

      const state = loadState();
      onChange(state.households[householdId]?.household ?? null);

      return () => {
        set?.delete(onChange);
      };
    },

    subscribeTrips(
      householdId: string,
      onChange: (trips: ShoppingTrip[]) => void
    ): Unsubscribe {
      let set = tripsListeners.get(householdId);
      if (!set) {
        set = new Set();
        tripsListeners.set(householdId, set);
      }
      set.add(onChange);

      const state = loadState();
      const data = state.households[householdId];
      onChange(data ? sortedTrips(data) : []);

      return () => {
        set?.delete(onChange);
      };
    },

    async createTrip(
      householdId: string,
      input: CreateTripInput
    ): Promise<ShoppingTrip> {
      const state = loadState();
      const data = getHouseholdData(state, householdId);
      const now = new Date().toISOString();
      const tripId = generateId("trip");
      const supermarketName = input.supermarketName
        ? clampStr(input.supermarketName.trim(), MAX_SUPERMARKET_NAME_LEN)
        : "";

      const trip: ShoppingTrip = {
        id: tripId,
        ...(supermarketName ? { supermarketName } : {}),
        status: "active",
        startedAt: now,
        totalAmount: 0,
        itemCount: 0,
        createdBy: input.createdBy,
        updatedAt: now,
      };

      data.trips[tripId] = trip;
      data.itemsByTrip[tripId] = {};

      persistState(state);
      notifyTrips(householdId);
      return trip;
    },

    async updateTrip(
      householdId: string,
      tripId: string,
      updates: UpdateTripInput
    ): Promise<ShoppingTrip> {
      const state = loadState();
      const data = getHouseholdData(state, householdId);
      const existing = data.trips[tripId];
      if (!existing) {
        throw new Error(`Compra não encontrada (${tripId}).`);
      }

      const now = new Date().toISOString();
      const updated: ShoppingTrip = {
        ...existing,
        ...updates,
        updatedAt: now,
      };

      if (updates.supermarketName !== undefined) {
        const trimmed = clampStr(
          updates.supermarketName.trim(),
          MAX_SUPERMARKET_NAME_LEN
        );
        if (trimmed) {
          updated.supermarketName = trimmed;
        } else {
          delete updated.supermarketName;
        }
      }

      data.trips[tripId] = updated;

      // If supermarketName changed on a completed trip, refresh its priceHistory entries
      if (
        updated.status === "completed" &&
        updates.supermarketName !== undefined
      ) {
        const items = Object.values(data.itemsByTrip[tripId] ?? {});
        const affectedKeys = new Set<string>();
        for (const item of items) {
          const entry = itemToPriceHistoryEntry(item, updated);
          if (!data.priceHistoryByProduct[item.canonicalKey]) {
            data.priceHistoryByProduct[item.canonicalKey] = {};
          }
          data.priceHistoryByProduct[item.canonicalKey][entry.id] = entry;
          affectedKeys.add(item.canonicalKey);
        }
        for (const key of affectedKeys) {
          recomputeProductInState(data, key);
        }
        notifyProducts(householdId);
      }

      persistState(state);
      notifyTrips(householdId);
      return updated;
    },

    subscribeTripItems(
      householdId: string,
      tripId: string,
      onChange: (items: ShoppingItem[]) => void
    ): Unsubscribe {
      const listenerKey = `${householdId}:${tripId}`;
      let set = tripItemsListeners.get(listenerKey);
      if (!set) {
        set = new Set();
        tripItemsListeners.set(listenerKey, set);
      }
      set.add(onChange);

      const state = loadState();
      const data = state.households[householdId];
      onChange(data ? sortedItems(data, tripId) : []);

      return () => {
        set?.delete(onChange);
      };
    },

    async addItem(
      householdId: string,
      tripId: string,
      input: AddItemInput
    ): Promise<ShoppingItem> {
      const state = loadState();
      const data = getHouseholdData(state, householdId);
      const trip = data.trips[tripId];
      if (!trip) {
        throw new Error(`Compra não encontrada (${tripId}).`);
      }

      const now = new Date().toISOString();
      const itemId = input.id ?? generateId("item");
      const trimmedName = clampStr(input.name.trim(), MAX_NAME_LEN);
      const canonicalName = clampStr(
        (input.canonicalName ?? trimmedName).trim(),
        MAX_CANONICAL_NAME_LEN
      );
      const canonicalKey = clampStr(
        input.canonicalKey?.trim() || slugifyCanonicalKey(canonicalName) || "item",
        MAX_CANONICAL_NAME_LEN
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
        id: itemId,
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

      if (!data.itemsByTrip[tripId]) {
        data.itemsByTrip[tripId] = {};
      }
      data.itemsByTrip[tripId][itemId] = item;

      const updatedTrip = recalculateTripTotals(data, tripId, now);

      if (updatedTrip.status === "completed") {
        const entry = itemToPriceHistoryEntry(item, updatedTrip);
        if (!data.priceHistoryByProduct[item.canonicalKey]) {
          data.priceHistoryByProduct[item.canonicalKey] = {};
        }
        data.priceHistoryByProduct[item.canonicalKey][entry.id] = entry;
        recomputeProductInState(
          data,
          item.canonicalKey,
          item.canonicalName,
          item.normalizedUnit
        );
        notifyProducts(householdId);
      }

      persistState(state);
      notifyTripItems(householdId, tripId);
      notifyTrips(householdId);
      return item;
    },

    async updateItem(
      householdId: string,
      tripId: string,
      itemId: string,
      updates: UpdateItemInput
    ): Promise<ShoppingItem> {
      const state = loadState();
      const data = getHouseholdData(state, householdId);
      const trip = data.trips[tripId];
      const existing = data.itemsByTrip[tripId]?.[itemId];

      if (!trip || !existing) {
        throw new Error(`Item não encontrado (${itemId}).`);
      }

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
              MAX_CANONICAL_NAME_LEN
            )
          : updates.canonicalName !== undefined ||
              (updates.name !== undefined &&
                existing.canonicalName === existing.name)
            ? clampStr(
                slugifyCanonicalKey(nextCanonicalName) || "item",
                MAX_CANONICAL_NAME_LEN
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

      data.itemsByTrip[tripId][itemId] = updatedItem;
      const updatedTrip = recalculateTripTotals(data, tripId, now);

      if (updatedTrip.status === "completed") {
        const entryId = buildPriceHistoryEntryId(tripId, itemId);

        if (existing.canonicalKey !== updatedItem.canonicalKey) {
          if (data.priceHistoryByProduct[existing.canonicalKey]) {
            delete data.priceHistoryByProduct[existing.canonicalKey][entryId];
          }
          recomputeProductInState(data, existing.canonicalKey);
        }

        const entry = itemToPriceHistoryEntry(updatedItem, updatedTrip);
        if (!data.priceHistoryByProduct[updatedItem.canonicalKey]) {
          data.priceHistoryByProduct[updatedItem.canonicalKey] = {};
        }
        data.priceHistoryByProduct[updatedItem.canonicalKey][entry.id] = entry;
        recomputeProductInState(
          data,
          updatedItem.canonicalKey,
          updatedItem.canonicalName,
          updatedItem.normalizedUnit
        );
        notifyProducts(householdId);
      }

      persistState(state);
      notifyTripItems(householdId, tripId);
      notifyTrips(householdId);
      return updatedItem;
    },

    async deleteItem(
      householdId: string,
      tripId: string,
      itemId: string
    ): Promise<void> {
      const state = loadState();
      const data = getHouseholdData(state, householdId);
      const trip = data.trips[tripId];
      const existing = data.itemsByTrip[tripId]?.[itemId];

      if (!trip || !existing) {
        return;
      }

      const now = new Date().toISOString();
      delete data.itemsByTrip[tripId][itemId];
      const updatedTrip = recalculateTripTotals(data, tripId, now);

      if (updatedTrip.status === "completed") {
        const entryId = buildPriceHistoryEntryId(tripId, itemId);
        if (data.priceHistoryByProduct[existing.canonicalKey]) {
          delete data.priceHistoryByProduct[existing.canonicalKey][entryId];
        }
        recomputeProductInState(data, existing.canonicalKey);
        notifyProducts(householdId);
      }

      persistState(state);
      notifyTripItems(householdId, tripId);
      notifyTrips(householdId);
    },

    async deleteTrip(householdId: string, tripId: string): Promise<void> {
      const state = loadState();
      const data = getHouseholdData(state, householdId);
      const trip = data.trips[tripId];

      if (!trip) {
        return;
      }

      if (trip.status !== "active") {
        throw new Error("Apenas compras em andamento podem ser excluídas.");
      }

      delete data.trips[tripId];
      delete data.itemsByTrip[tripId];

      persistState(state);
      notifyTripItems(householdId, tripId);
      notifyTrips(householdId);
    },

    async completeTrip(
      householdId: string,
      tripId: string
    ): Promise<ShoppingTrip> {
      const state = loadState();
      const data = getHouseholdData(state, householdId);
      const trip = data.trips[tripId];
      if (!trip) {
        throw new Error(`Compra não encontrada (${tripId}).`);
      }

      const now = new Date().toISOString();
      const completedTrip: ShoppingTrip = {
        ...recalculateTripTotals(data, tripId, now),
        status: "completed",
        completedAt: trip.completedAt ?? now,
        updatedAt: now,
      };
      data.trips[tripId] = completedTrip;

      const items = Object.values(data.itemsByTrip[tripId] ?? {});
      const affectedProducts = new Map<
        string,
        { canonicalName: string; normalizedUnit: ProductSummary["normalizedUnit"] }
      >();

      for (const item of items) {
        const entry = itemToPriceHistoryEntry(item, completedTrip);
        if (!data.priceHistoryByProduct[item.canonicalKey]) {
          data.priceHistoryByProduct[item.canonicalKey] = {};
        }
        data.priceHistoryByProduct[item.canonicalKey][entry.id] = entry;
        affectedProducts.set(item.canonicalKey, {
          canonicalName: item.canonicalName,
          normalizedUnit: item.normalizedUnit,
        });
      }

      for (const [key, meta] of affectedProducts.entries()) {
        recomputeProductInState(data, key, meta.canonicalName, meta.normalizedUnit);
      }

      persistState(state);
      notifyTrips(householdId);
      notifyProducts(householdId);
      return completedTrip;
    },

    subscribeProducts(
      householdId: string,
      onChange: (products: ProductSummary[]) => void
    ): Unsubscribe {
      let set = productsListeners.get(householdId);
      if (!set) {
        set = new Set();
        productsListeners.set(householdId, set);
      }
      set.add(onChange);

      const state = loadState();
      const data = state.households[householdId];
      onChange(data ? sortedProducts(data) : []);

      return () => {
        set?.delete(onChange);
      };
    },

    async getProductPriceHistory(
      householdId: string,
      canonicalKey: string
    ): Promise<PriceHistoryEntry[]> {
      const state = loadState();
      const data = state.households[householdId];
      if (!data) {
        return [];
      }

      const historyMap = data.priceHistoryByProduct[canonicalKey] ?? {};
      return Object.values(historyMap).sort((a, b) =>
        a.date.localeCompare(b.date)
      );
    },

    async seedDemoData(householdId: string, userId: string): Promise<void> {
      const state = loadState();
      const data = getHouseholdData(state, householdId);

      const now = Date.now();
      const daysAgo = (days: number) =>
        new Date(now - days * 24 * 60 * 60 * 1000).toISOString();

      interface SeedItemSpec {
        name: string;
        canonicalKey: string;
        canonicalName: string;
        brand?: string;
        quantity: number;
        unit: UnitType;
        unitPrice: number;
        totalPrice?: number;
      }

      const demoTrips: Array<{
        daysAgo: number;
        supermarketName: string;
        items: SeedItemSpec[];
      }> = [
        {
          daysAgo: 84,
          supermarketName: "Carrefour",
          items: [
            {
              name: "Leite condensado Moça 395g",
              canonicalKey: "leite-condensado",
              canonicalName: "Leite condensado",
              brand: "Moça",
              quantity: 2,
              unit: "un",
              unitPrice: 6.19,
            },
            {
              name: "Arroz Camil 5kg",
              canonicalKey: "arroz-5kg",
              canonicalName: "Arroz 5kg",
              brand: "Camil",
              quantity: 1,
              unit: "un",
              unitPrice: 26.9,
            },
            {
              name: "Queijo mussarela fatiado",
              canonicalKey: "queijo-mussarela",
              canonicalName: "Queijo mussarela",
              quantity: 0.5,
              unit: "kg",
              unitPrice: 42.0,
              totalPrice: 21.0,
            },
            {
              name: "Café Pilão 500g",
              canonicalKey: "cafe-500g",
              canonicalName: "Café 500g",
              brand: "Pilão",
              quantity: 1,
              unit: "un",
              unitPrice: 16.9,
            },
            {
              name: "Leite integral Italac 1L",
              canonicalKey: "leite-integral",
              canonicalName: "Leite integral",
              brand: "Italac",
              quantity: 6,
              unit: "l",
              unitPrice: 4.79,
            },
          ],
        },
        {
          daysAgo: 54,
          supermarketName: "Atacadão",
          items: [
            {
              name: "Leite condensado Moça 395g",
              canonicalKey: "leite-condensado",
              canonicalName: "Leite condensado",
              brand: "Moça",
              quantity: 3,
              unit: "un",
              unitPrice: 6.89,
            },
            {
              name: "Arroz Tio João 5kg",
              canonicalKey: "arroz-5kg",
              canonicalName: "Arroz 5kg",
              brand: "Tio João",
              quantity: 1,
              unit: "un",
              unitPrice: 28.5,
            },
            {
              name: "Queijo mussarela peça",
              canonicalKey: "queijo-mussarela",
              canonicalName: "Queijo mussarela",
              quantity: 0.6,
              unit: "kg",
              unitPrice: 45.0,
              totalPrice: 27.0,
            },
            {
              name: "Café Melitta 500g",
              canonicalKey: "cafe-500g",
              canonicalName: "Café 500g",
              brand: "Melitta",
              quantity: 2,
              unit: "un",
              unitPrice: 18.5,
            },
            {
              name: "Feijão carioca Camil 1kg",
              canonicalKey: "feijao-carioca-1kg",
              canonicalName: "Feijão carioca 1kg",
              brand: "Camil",
              quantity: 2,
              unit: "kg",
              unitPrice: 7.8,
            },
            {
              name: "Azeite extra virgem Gallo 500ml",
              canonicalKey: "azeite-extra-virgem",
              canonicalName: "Azeite extra virgem",
              brand: "Gallo",
              quantity: 1,
              unit: "un",
              unitPrice: 39.9,
            },
          ],
        },
        {
          daysAgo: 26,
          supermarketName: "Assaí",
          items: [
            {
              name: "Leite condensado Itambé 395g",
              canonicalKey: "leite-condensado",
              canonicalName: "Leite condensado",
              brand: "Itambé",
              quantity: 2,
              unit: "un",
              unitPrice: 7.45,
            },
            {
              name: "Arroz Camil 5kg",
              canonicalKey: "arroz-5kg",
              canonicalName: "Arroz 5kg",
              brand: "Camil",
              quantity: 1,
              unit: "un",
              unitPrice: 29.9,
            },
            {
              name: "Queijo mussarela fatiado",
              canonicalKey: "queijo-mussarela",
              canonicalName: "Queijo mussarela",
              quantity: 0.4,
              unit: "kg",
              unitPrice: 48.0,
              totalPrice: 19.2,
            },
            {
              name: "Café Pilão 500g",
              canonicalKey: "cafe-500g",
              canonicalName: "Café 500g",
              brand: "Pilão",
              quantity: 1,
              unit: "un",
              unitPrice: 19.9,
            },
            {
              name: "Leite integral Piracanjuba 1L",
              canonicalKey: "leite-integral",
              canonicalName: "Leite integral",
              brand: "Piracanjuba",
              quantity: 6,
              unit: "l",
              unitPrice: 5.19,
            },
            {
              name: "Feijão carioca Camil 1kg",
              canonicalKey: "feijao-carioca-1kg",
              canonicalName: "Feijão carioca 1kg",
              brand: "Camil",
              quantity: 2,
              unit: "kg",
              unitPrice: 8.4,
            },
          ],
        },
        {
          daysAgo: 5,
          supermarketName: "Carrefour",
          items: [
            {
              name: "Leite condensado Moça 395g",
              canonicalKey: "leite-condensado",
              canonicalName: "Leite condensado",
              brand: "Moça",
              quantity: 3,
              unit: "un",
              unitPrice: 6.49,
            },
            {
              name: "Arroz Camil 5kg",
              canonicalKey: "arroz-5kg",
              canonicalName: "Arroz 5kg",
              brand: "Camil",
              quantity: 1,
              unit: "un",
              unitPrice: 27.4,
            },
            {
              name: "Queijo mussarela fatiado",
              canonicalKey: "queijo-mussarela",
              canonicalName: "Queijo mussarela",
              quantity: 0.5,
              unit: "kg",
              unitPrice: 44.0,
              totalPrice: 22.0,
            },
            {
              name: "Café Melitta 500g",
              canonicalKey: "cafe-500g",
              canonicalName: "Café 500g",
              brand: "Melitta",
              quantity: 1,
              unit: "un",
              unitPrice: 21.4,
            },
            {
              name: "Leite integral Italac 1L",
              canonicalKey: "leite-integral",
              canonicalName: "Leite integral",
              brand: "Italac",
              quantity: 6,
              unit: "l",
              unitPrice: 4.89,
            },
            {
              name: "Azeite extra virgem Gallo 500ml",
              canonicalKey: "azeite-extra-virgem",
              canonicalName: "Azeite extra virgem",
              brand: "Gallo",
              quantity: 1,
              unit: "un",
              unitPrice: 44.9,
            },
          ],
        },
      ];

      const affectedProducts = new Map<
        string,
        { canonicalName: string; normalizedUnit: ProductSummary["normalizedUnit"] }
      >();

      for (const spec of demoTrips) {
        const timestamp = daysAgo(spec.daysAgo);
        const tripId = generateId("trip_demo");
        const tripItems: Record<string, ShoppingItem> = {};
        let tripTotal = 0;

        for (const itemSpec of spec.items) {
          const itemId = generateId("item_demo");
          const prices = resolveItemPrices(
            itemSpec.quantity,
            itemSpec.unit,
            itemSpec.unitPrice,
            itemSpec.totalPrice
          );
          const item: ShoppingItem = {
            id: itemId,
            name: itemSpec.name,
            canonicalKey: itemSpec.canonicalKey,
            canonicalName: itemSpec.canonicalName,
            ...(itemSpec.brand ? { brand: itemSpec.brand } : {}),
            quantity: itemSpec.quantity,
            unit: itemSpec.unit,
            unitPrice: prices.unitPrice,
            normalizedUnitPrice: prices.normalizedUnitPrice,
            normalizedUnit: prices.normalizedUnit,
            totalPrice: prices.totalPrice,
            inputMethod: "voice",
            createdBy: userId,
            createdAt: timestamp,
            updatedAt: timestamp,
          };
          tripItems[itemId] = item;
          tripTotal += item.totalPrice;
        }

        const trip: ShoppingTrip = {
          id: tripId,
          supermarketName: spec.supermarketName,
          status: "completed",
          startedAt: timestamp,
          completedAt: timestamp,
          totalAmount: roundCurrency(tripTotal),
          itemCount: spec.items.length,
          createdBy: userId,
          updatedAt: timestamp,
        };

        data.trips[tripId] = trip;
        data.itemsByTrip[tripId] = tripItems;

        for (const item of Object.values(tripItems)) {
          const entry = itemToPriceHistoryEntry(item, trip);
          if (!data.priceHistoryByProduct[item.canonicalKey]) {
            data.priceHistoryByProduct[item.canonicalKey] = {};
          }
          data.priceHistoryByProduct[item.canonicalKey][entry.id] = entry;
          affectedProducts.set(item.canonicalKey, {
            canonicalName: item.canonicalName,
            normalizedUnit: item.normalizedUnit,
          });
        }
      }

      for (const [key, meta] of affectedProducts.entries()) {
        recomputeProductInState(data, key, meta.canonicalName, meta.normalizedUnit);
      }

      persistState(state);
      notifyTrips(householdId);
      notifyProducts(householdId);
    },
  };
}

export const localRepository: GroceryRepository = createLocalRepository();
