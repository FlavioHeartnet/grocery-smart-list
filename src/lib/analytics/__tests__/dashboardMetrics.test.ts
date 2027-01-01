import { describe, expect, it } from "vitest";
import {
  buildPriceEvolutionSeries,
  computeMostRelevantProducts,
  computeSpendingByDay,
  computeSummaryKpis,
  computeTopExpensiveProducts,
} from "@/lib/analytics/dashboardMetrics";
import type {
  PriceHistoryEntry,
  ProductSummary,
  ShoppingTrip,
} from "@/types/grocery";

function makeTrip(overrides: Partial<ShoppingTrip> = {}): ShoppingTrip {
  return {
    id: "trip_1",
    supermarketName: "Carrefour",
    status: "completed",
    startedAt: "2026-10-10T10:00:00.000Z",
    completedAt: "2026-10-10T11:00:00.000Z",
    totalAmount: 100,
    itemCount: 4,
    createdBy: "user_1",
    updatedAt: "2026-10-10T11:00:00.000Z",
    ...overrides,
  };
}

function makeProduct(overrides: Partial<ProductSummary> = {}): ProductSummary {
  return {
    canonicalKey: "leite-condensado",
    canonicalName: "Leite condensado",
    normalizedUnit: "un",
    lastUnitPrice: 6.5,
    minUnitPrice: 6.19,
    maxUnitPrice: 7.45,
    totalQuantityBought: 10,
    totalSpent: 67.5,
    purchaseCount: 4,
    lastPurchasedAt: "2026-12-20T12:00:00.000Z",
    lastSupermarket: "Carrefour",
    ...overrides,
  };
}

function makeHistoryEntry(
  overrides: Partial<PriceHistoryEntry> = {}
): PriceHistoryEntry {
  return {
    id: "trip_1__item_1",
    tripId: "trip_1",
    date: "2026-10-10T11:00:00.000Z",
    supermarketName: "Carrefour",
    brand: "Moça",
    unitPrice: 6.19,
    normalizedUnitPrice: 6.19,
    normalizedUnit: "un",
    quantity: 2,
    totalPrice: 12.38,
    itemName: "Leite condensado Moça 395g",
    ...overrides,
  };
}

describe("dashboardMetrics", () => {
  describe("computeSummaryKpis", () => {
    it("computes totalSpent, completedTripCount, averageTicket, and currentMonthSpent from completed trips only", () => {
      const trips: ShoppingTrip[] = [
        makeTrip({
          id: "t1",
          status: "completed",
          completedAt: "2026-11-15T12:00:00.000Z",
          totalAmount: 120.5,
        }),
        makeTrip({
          id: "t2",
          status: "completed",
          completedAt: "2026-12-05T14:00:00.000Z",
          totalAmount: 200.0,
        }),
        makeTrip({
          id: "t3",
          status: "completed",
          completedAt: "2026-12-20T18:00:00.000Z",
          totalAmount: 159.5,
        }),
        makeTrip({
          id: "t_active",
          status: "active",
          completedAt: undefined,
          startedAt: "2026-12-30T10:00:00.000Z",
          totalAmount: 999.99,
        }),
      ];

      const kpis = computeSummaryKpis(trips, new Date("2026-12-31T12:00:00.000Z"));

      expect(kpis).toEqual({
        totalSpent: 480,
        completedTripCount: 3,
        averageTicket: 160,
        currentMonthSpent: 359.5,
      });
    });

    it("returns zeros when there are no completed trips", () => {
      const kpis = computeSummaryKpis([
        makeTrip({ id: "t_active", status: "active", totalAmount: 85 }),
      ]);

      expect(kpis).toEqual({
        totalSpent: 0,
        completedTripCount: 0,
        averageTicket: 0,
        currentMonthSpent: 0,
      });
    });

    it("counts late-evening BRT trips after 21:00 (next UTC day/month) in the Brazilian month", () => {
      // 2027-01-01T00:30:00.000Z is 2026-12-31 21:30 BRT (month 2026-12)
      const trips: ShoppingTrip[] = [
        makeTrip({
          id: "t_dec_evening",
          status: "completed",
          completedAt: "2027-01-01T00:30:00.000Z",
          totalAmount: 145.5,
        }),
        makeTrip({
          id: "t_dec_day",
          status: "completed",
          completedAt: "2026-12-15T15:00:00.000Z",
          totalAmount: 54.5,
        }),
      ];

      const kpis = computeSummaryKpis(
        trips,
        new Date("2027-01-01T00:30:00.000Z")
      );

      expect(kpis.currentMonthSpent).toBe(200);
    });
  });

  describe("computeSpendingByDay", () => {
    it("aggregates completed trips by calendar day chronologically and ignores active trips", () => {
      const trips: ShoppingTrip[] = [
        makeTrip({
          id: "t3",
          supermarketName: "Assaí",
          completedAt: "2026-12-10T15:00:00.000Z",
          totalAmount: 180.25,
          itemCount: 7,
        }),
        makeTrip({
          id: "t1",
          supermarketName: "Carrefour",
          completedAt: "2026-10-12T09:00:00.000Z",
          totalAmount: 95.5,
          itemCount: 3,
        }),
        makeTrip({
          id: "t2",
          supermarketName: "Atacadão",
          completedAt: "2026-10-12T18:30:00.000Z",
          totalAmount: 54.5,
          itemCount: 2,
        }),
        makeTrip({
          id: "t2_dup",
          supermarketName: "Carrefour",
          completedAt: "2026-10-12T20:00:00.000Z",
          totalAmount: 10.0,
          itemCount: 1,
        }),
        makeTrip({
          id: "t_active",
          status: "active",
          supermarketName: "Pão de Açúcar",
          startedAt: "2026-12-10T16:00:00.000Z",
          completedAt: undefined,
          totalAmount: 500,
          itemCount: 10,
        }),
      ];

      const series = computeSpendingByDay(trips);

      expect(series).toHaveLength(2);
      expect(series[0]).toEqual({
        dateKey: "2026-10-12",
        label: "12/10/2026",
        totalAmount: 160,
        tripCount: 3,
        itemCount: 6,
        supermarkets: ["Carrefour", "Atacadão"],
      });
      expect(series[1]).toEqual({
        dateKey: "2026-12-10",
        label: "10/12/2026",
        totalAmount: 180.25,
        tripCount: 1,
        itemCount: 7,
        supermarkets: ["Assaí"],
      });
    });

    it("buckets late-evening BRT trips after 21:00 on the Brazilian calendar day", () => {
      const series = computeSpendingByDay([
        makeTrip({
          id: "t_nye_brt",
          supermarketName: "Carrefour",
          completedAt: "2027-01-01T00:30:00.000Z",
          totalAmount: 89.9,
          itemCount: 3,
        }),
      ]);

      expect(series).toEqual([
        {
          dateKey: "2026-12-31",
          label: "31/12/2026",
          totalAmount: 89.9,
          tripCount: 1,
          itemCount: 3,
          supermarkets: ["Carrefour"],
        },
      ]);
    });
  });

  describe("computeTopExpensiveProducts", () => {
    it("ranks products by maxUnitPrice desc and tie-breaks by lastUnitPrice desc", () => {
      const products: ProductSummary[] = [
        makeProduct({
          canonicalKey: "leite",
          canonicalName: "Leite integral",
          maxUnitPrice: 5.5,
          lastUnitPrice: 5.2,
        }),
        makeProduct({
          canonicalKey: "queijo",
          canonicalName: "Queijo mussarela",
          maxUnitPrice: 48.0,
          lastUnitPrice: 44.0,
        }),
        makeProduct({
          canonicalKey: "azeite",
          canonicalName: "Azeite extra virgem",
          maxUnitPrice: 48.0,
          lastUnitPrice: 47.9,
        }),
        makeProduct({
          canonicalKey: "arroz",
          canonicalName: "Arroz 5kg",
          maxUnitPrice: 29.9,
          lastUnitPrice: 27.4,
        }),
      ];

      const ranked = computeTopExpensiveProducts(products, 3);

      expect(ranked.map((p) => p.canonicalKey)).toEqual([
        "azeite",
        "queijo",
        "arroz",
      ]);
    });
  });

  describe("computeMostRelevantProducts", () => {
    it("ranks products by purchaseCount desc and then totalSpent desc", () => {
      const products: ProductSummary[] = [
        makeProduct({
          canonicalKey: "azeite",
          canonicalName: "Azeite",
          purchaseCount: 2,
          totalSpent: 90,
        }),
        makeProduct({
          canonicalKey: "leite-condensado",
          canonicalName: "Leite condensado",
          purchaseCount: 4,
          totalSpent: 65,
        }),
        makeProduct({
          canonicalKey: "arroz",
          canonicalName: "Arroz 5kg",
          purchaseCount: 4,
          totalSpent: 112.7,
        }),
        makeProduct({
          canonicalKey: "feijao",
          canonicalName: "Feijão",
          purchaseCount: 3,
          totalSpent: 48,
        }),
      ];

      const ranked = computeMostRelevantProducts(products, 3);

      expect(ranked.map((p) => p.canonicalKey)).toEqual([
        "arroz",
        "leite-condensado",
        "feijao",
      ]);
    });
  });

  describe("buildPriceEvolutionSeries", () => {
    const entries: PriceHistoryEntry[] = [
      makeHistoryEntry({
        id: "e3",
        date: "2026-12-10T10:00:00.000Z",
        brand: "Itambé",
        supermarketName: "Assaí",
        unitPrice: 7.45,
        normalizedUnitPrice: 7.45,
        itemName: "Leite condensado Itambé",
      }),
      makeHistoryEntry({
        id: "e1",
        date: "2026-10-10T10:00:00.000Z",
        brand: "Moça",
        supermarketName: "Carrefour",
        unitPrice: 6.0,
        normalizedUnitPrice: 6.0,
        itemName: "Leite condensado Moça",
      }),
      makeHistoryEntry({
        id: "e2",
        date: "2026-11-10T10:00:00.000Z",
        brand: "Moça",
        supermarketName: "Atacadão",
        unitPrice: 6.9,
        normalizedUnitPrice: 6.9,
        itemName: "Leite condensado Moça",
      }),
    ];

    it("returns chronologically sorted points, availableBrands, min/max/latest, and percentage delta", () => {
      const result = buildPriceEvolutionSeries(entries);

      expect(result.points.map((p) => p.normalizedUnitPrice)).toEqual([
        6.0, 6.9, 7.45,
      ]);
      expect(result.points[0]).toMatchObject({
        date: "2026-10-10T10:00:00.000Z",
        label: "10/10/2026",
        brand: "Moça",
        supermarketName: "Carrefour",
      });
      expect(result.availableBrands).toEqual(["Itambé", "Moça"]);
      expect(result.minPrice).toBe(6.0);
      expect(result.maxPrice).toBe(7.45);
      expect(result.latestPrice).toBe(7.45);
      // ((7.45 - 6.0) / 6.0) * 100 = 24.1666... -> 24.2
      expect(result.percentChange).toBeCloseTo(24.2, 1);
      expect(result.normalizedUnit).toBe("un");
    });

    it("supports optional case-insensitive brand filter while keeping all availableBrands", () => {
      const result = buildPriceEvolutionSeries(entries, "  moça ");

      expect(result.points).toHaveLength(2);
      expect(result.points.map((p) => p.brand)).toEqual(["Moça", "Moça"]);
      expect(result.availableBrands).toEqual(["Itambé", "Moça"]);
      expect(result.minPrice).toBe(6.0);
      expect(result.maxPrice).toBe(6.9);
      expect(result.latestPrice).toBe(6.9);
      expect(result.percentChange).toBeCloseTo(15.0, 1);
    });

    it("returns null percentChange when fewer than 2 points exist", () => {
      const result = buildPriceEvolutionSeries(entries, "Itambé");

      expect(result.points).toHaveLength(1);
      expect(result.percentChange).toBeNull();
    });

    it("excludes entries with normalizedUnitPrice <= 0 so unpriced items do not distort the chart", () => {
      const withZeroPrice: PriceHistoryEntry[] = [
        ...entries,
        makeHistoryEntry({
          id: "e_zero",
          date: "2026-12-20T10:00:00.000Z",
          brand: "Sem Preço",
          supermarketName: "Carrefour",
          unitPrice: 0,
          normalizedUnitPrice: 0,
          totalPrice: 0,
          itemName: "Leite condensado sem preço",
        }),
      ];

      const result = buildPriceEvolutionSeries(withZeroPrice);

      expect(result.points).toHaveLength(3);
      expect(result.points.map((p) => p.normalizedUnitPrice)).toEqual([
        6.0, 6.9, 7.45,
      ]);
      expect(result.minPrice).toBe(6.0);
      expect(result.latestPrice).toBe(7.45);
      expect(result.percentChange).toBeCloseTo(24.2, 1);
      expect(result.availableBrands).toEqual(["Itambé", "Moça"]);
    });

    it("filters out incompatible units when mixed normalizedUnits exist and flags hasMixedUnits", () => {
      const mixed: PriceHistoryEntry[] = [
        makeHistoryEntry({
          id: "e_un",
          date: "2026-10-01T10:00:00.000Z",
          unitPrice: 5,
          normalizedUnitPrice: 5,
          normalizedUnit: "un",
          totalPrice: 5,
          itemName: "Tomate",
        }),
        makeHistoryEntry({
          id: "e_kg_1",
          date: "2026-11-01T10:00:00.000Z",
          unitPrice: 10,
          normalizedUnitPrice: 10,
          normalizedUnit: "kg",
          totalPrice: 10,
          itemName: "Tomate",
        }),
        makeHistoryEntry({
          id: "e_kg_2",
          date: "2026-12-01T10:00:00.000Z",
          unitPrice: 12,
          normalizedUnitPrice: 12,
          normalizedUnit: "kg",
          totalPrice: 12,
          itemName: "Tomate",
        }),
      ];

      const result = buildPriceEvolutionSeries(mixed);

      expect(result.normalizedUnit).toBe("kg");
      expect(result.hasMixedUnits).toBe(true);
      expect(result.points).toHaveLength(2);
      expect(result.points.map((p) => p.normalizedUnitPrice)).toEqual([10, 12]);
      expect(result.minPrice).toBe(10);
      expect(result.maxPrice).toBe(12);
      expect(result.latestPrice).toBe(12);
      expect(result.percentChange).toBeCloseTo(20.0, 1);
    });
  });
});
