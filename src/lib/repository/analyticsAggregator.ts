import type {
  NormalizedUnit,
  PriceHistoryEntry,
  ProductSummary,
  ShoppingItem,
  ShoppingTrip,
} from "@/types/grocery";

function roundCurrency(value: number): number {
  return Math.round(value * 100) / 100;
}

function roundQuantity(value: number): number {
  return Math.round(value * 10000) / 10000;
}

/**
 * Deterministic price history entry ID tying an entry 1-to-1 to its trip item.
 */
export function buildPriceHistoryEntryId(tripId: string, itemId: string): string {
  return `${tripId}_${itemId}`;
}

/**
 * Converts a ShoppingItem from a completed trip into a PriceHistoryEntry.
 */
export function itemToPriceHistoryEntry(
  item: ShoppingItem,
  trip: Pick<ShoppingTrip, "id" | "completedAt" | "startedAt" | "supermarketName">
): PriceHistoryEntry {
  const entry: PriceHistoryEntry = {
    id: buildPriceHistoryEntryId(trip.id, item.id),
    tripId: trip.id,
    date: trip.completedAt ?? trip.startedAt,
    unitPrice: roundCurrency(item.unitPrice),
    normalizedUnitPrice: roundCurrency(item.normalizedUnitPrice),
    normalizedUnit: item.normalizedUnit,
    quantity: roundQuantity(item.quantity),
    totalPrice: roundCurrency(item.totalPrice),
    itemName: item.name,
  };

  if (trip.supermarketName) {
    entry.supermarketName = trip.supermarketName;
  }
  if (item.brand) {
    entry.brand = item.brand;
  }

  return entry;
}

/**
 * Recomputes a ProductSummary purely from all current PriceHistoryEntry records
 * for that product, ensuring min/max/last extremes are never stale after edits or deletions.
 */
export function recomputeProductSummary(
  canonicalKey: string,
  canonicalName: string,
  normalizedUnit: NormalizedUnit,
  entries: PriceHistoryEntry[]
): ProductSummary | null {
  if (entries.length === 0) {
    return null;
  }

  const sorted = [...entries].sort((a, b) => {
    if (a.date !== b.date) {
      return a.date < b.date ? -1 : 1;
    }
    if (a.id !== b.id) {
      return a.id < b.id ? -1 : 1;
    }
    return 0;
  });

  const latest = sorted[sorted.length - 1];
  const effectiveUnit: NormalizedUnit = latest.normalizedUnit ?? normalizedUnit;

  const sameUnitEntries = sorted.filter(
    (entry) => entry.normalizedUnit === effectiveUnit
  );

  const positivePrices = sameUnitEntries
    .map((entry) => entry.normalizedUnitPrice)
    .filter((price) => Number.isFinite(price) && price > 0);

  const minUnitPrice =
    positivePrices.length > 0 ? roundCurrency(Math.min(...positivePrices)) : 0;
  const maxUnitPrice =
    positivePrices.length > 0 ? roundCurrency(Math.max(...positivePrices)) : 0;

  let totalSpent = 0;
  for (const entry of sorted) {
    if (Number.isFinite(entry.totalPrice)) {
      totalSpent += entry.totalPrice;
    }
  }

  let totalQuantityBought = 0;
  for (const entry of sameUnitEntries) {
    if (Number.isFinite(entry.quantity)) {
      totalQuantityBought += entry.quantity;
    }
  }

  const summary: ProductSummary = {
    canonicalKey,
    canonicalName,
    normalizedUnit: effectiveUnit,
    lastUnitPrice: roundCurrency(
      Number.isFinite(latest.normalizedUnitPrice) ? latest.normalizedUnitPrice : 0
    ),
    minUnitPrice,
    maxUnitPrice,
    totalQuantityBought: roundQuantity(totalQuantityBought),
    totalSpent: roundCurrency(totalSpent),
    purchaseCount: sorted.length,
    lastPurchasedAt: latest.date,
  };

  if (latest.supermarketName) {
    summary.lastSupermarket = latest.supermarketName;
  }

  return summary;
}
