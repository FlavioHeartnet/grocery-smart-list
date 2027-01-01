import { describe, expect, it } from "vitest";
import { recomputeProductSummary } from "@/lib/repository/analyticsAggregator";
import type { PriceHistoryEntry } from "@/types/grocery";

function makeEntry(overrides: Partial<PriceHistoryEntry> = {}): PriceHistoryEntry {
  return {
    id: "trip-1_item-1",
    tripId: "trip-1",
    date: "2026-10-10T14:00:00.000Z",
    supermarketName: "Carrefour",
    brand: "Moça",
    unitPrice: 6.5,
    normalizedUnitPrice: 6.5,
    normalizedUnit: "un",
    quantity: 2,
    totalPrice: 13.0,
    itemName: "Leite condensado Moça",
    ...overrides,
  };
}

describe("recomputeProductSummary", () => {
  it("returns null when there are no price history entries", () => {
    const result = recomputeProductSummary(
      "leite-condensado",
      "Leite condensado",
      "un",
      []
    );
    expect(result).toBeNull();
  });

  it("computes min, max, last price, totals, count, and lastSupermarket across multiple entries", () => {
    const entries: PriceHistoryEntry[] = [
      makeEntry({
        id: "trip-2_item-1",
        tripId: "trip-2",
        date: "2026-11-15T15:00:00.000Z",
        supermarketName: "Atacadão",
        unitPrice: 7.2,
        normalizedUnitPrice: 7.2,
        quantity: 3,
        totalPrice: 21.6,
      }),
      makeEntry({
        id: "trip-1_item-1",
        tripId: "trip-1",
        date: "2026-10-10T14:00:00.000Z",
        supermarketName: "Carrefour",
        unitPrice: 5.99,
        normalizedUnitPrice: 5.99,
        quantity: 2,
        totalPrice: 11.98,
      }),
      makeEntry({
        id: "trip-3_item-1",
        tripId: "trip-3",
        date: "2026-12-20T18:30:00.000Z",
        supermarketName: "Assaí",
        unitPrice: 6.45,
        normalizedUnitPrice: 6.45,
        quantity: 4,
        totalPrice: 25.8,
      }),
    ];

    const summary = recomputeProductSummary(
      "leite-condensado",
      "Leite condensado",
      "un",
      entries
    );

    expect(summary).toEqual({
      canonicalKey: "leite-condensado",
      canonicalName: "Leite condensado",
      normalizedUnit: "un",
      minUnitPrice: 5.99,
      maxUnitPrice: 7.2,
      lastUnitPrice: 6.45,
      totalQuantityBought: 9,
      totalSpent: 59.38,
      purchaseCount: 3,
      lastPurchasedAt: "2026-12-20T18:30:00.000Z",
      lastSupermarket: "Assaí",
    });
  });

  it("lowers maxUnitPrice accurately when the previously most-expensive entry is deleted (no stale extremes)", () => {
    const initialEntries: PriceHistoryEntry[] = [
      makeEntry({
        id: "trip-1_item-1",
        tripId: "trip-1",
        date: "2026-10-10T14:00:00.000Z",
        supermarketName: "Carrefour",
        normalizedUnitPrice: 6.1,
        unitPrice: 6.1,
        quantity: 1,
        totalPrice: 6.1,
      }),
      makeEntry({
        id: "trip-2_item-1",
        tripId: "trip-2",
        date: "2026-11-10T14:00:00.000Z",
        supermarketName: "Pão de Açúcar",
        normalizedUnitPrice: 9.8,
        unitPrice: 9.8,
        quantity: 1,
        totalPrice: 9.8,
      }),
      makeEntry({
        id: "trip-3_item-1",
        tripId: "trip-3",
        date: "2026-12-10T14:00:00.000Z",
        supermarketName: "Atacadão",
        normalizedUnitPrice: 6.75,
        unitPrice: 6.75,
        quantity: 2,
        totalPrice: 13.5,
      }),
    ];

    const beforeDelete = recomputeProductSummary(
      "leite-condensado",
      "Leite condensado",
      "un",
      initialEntries
    );
    expect(beforeDelete?.maxUnitPrice).toBe(9.8);

    // Delete the 9.80 outlier entry and recompute
    const remainingEntries = initialEntries.filter((e) => e.id !== "trip-2_item-1");
    const afterDelete = recomputeProductSummary(
      "leite-condensado",
      "Leite condensado",
      "un",
      remainingEntries
    );

    expect(afterDelete).not.toBeNull();
    expect(afterDelete?.maxUnitPrice).toBe(6.75);
    expect(afterDelete?.minUnitPrice).toBe(6.1);
    expect(afterDelete?.lastUnitPrice).toBe(6.75);
    expect(afterDelete?.purchaseCount).toBe(2);
    expect(afterDelete?.totalQuantityBought).toBe(3);
    expect(afterDelete?.totalSpent).toBe(19.6);
  });

  it("handles fractional kg quantities and normalized unit prices without floating-point drift", () => {
    const entries: PriceHistoryEntry[] = [
      makeEntry({
        id: "trip-1_item-1",
        date: "2026-10-01T10:00:00.000Z",
        unitPrice: 44,
        normalizedUnitPrice: 44,
        normalizedUnit: "kg",
        quantity: 0.5,
        totalPrice: 22,
        itemName: "Queijo mussarela",
      }),
      makeEntry({
        id: "trip-2_item-1",
        date: "2026-11-01T10:00:00.000Z",
        unitPrice: 48,
        normalizedUnitPrice: 48,
        normalizedUnit: "kg",
        quantity: 0.25,
        totalPrice: 12,
        itemName: "Queijo mussarela",
      }),
    ];

    const summary = recomputeProductSummary(
      "queijo-mussarela",
      "Queijo mussarela",
      "kg",
      entries
    );

    expect(summary?.totalQuantityBought).toBe(0.75);
    expect(summary?.totalSpent).toBe(34);
    expect(summary?.minUnitPrice).toBe(44);
    expect(summary?.maxUnitPrice).toBe(48);
    expect(summary?.lastUnitPrice).toBe(48);
  });

  it("isolates min/max/quantity to the latest normalizedUnit when mixed units exist while keeping totalSpent and purchaseCount across all entries", () => {
    const entries: PriceHistoryEntry[] = [
      makeEntry({
        id: "trip-1_item-1",
        date: "2026-10-01T10:00:00.000Z",
        unitPrice: 5,
        normalizedUnitPrice: 5,
        normalizedUnit: "un",
        quantity: 1,
        totalPrice: 5,
        itemName: "Tomate",
      }),
      makeEntry({
        id: "trip-2_item-1",
        date: "2026-11-01T10:00:00.000Z",
        unitPrice: 12,
        normalizedUnitPrice: 12,
        normalizedUnit: "kg",
        quantity: 1,
        totalPrice: 12,
        itemName: "Tomate",
      }),
      makeEntry({
        id: "trip-3_item-1",
        date: "2026-12-01T10:00:00.000Z",
        unitPrice: 10,
        normalizedUnitPrice: 10,
        normalizedUnit: "kg",
        quantity: 2,
        totalPrice: 20,
        itemName: "Tomate",
      }),
    ];

    const summary = recomputeProductSummary("tomate", "Tomate", "un", entries);

    expect(summary).not.toBeNull();
    expect(summary?.normalizedUnit).toBe("kg");
    expect(summary?.minUnitPrice).toBe(10);
    expect(summary?.maxUnitPrice).toBe(12);
    expect(summary?.lastUnitPrice).toBe(10);
    expect(summary?.totalQuantityBought).toBe(3);
    expect(summary?.totalSpent).toBe(37);
    expect(summary?.purchaseCount).toBe(3);
  });
});
