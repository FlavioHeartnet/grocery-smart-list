import { describe, expect, it } from "vitest";
import { comparePriceWithHistory, parseDecimalInput } from "@/lib/format";
import type { ProductSummary } from "@/types/grocery";

const cafe: ProductSummary = {
  canonicalKey: "cafe",
  canonicalName: "Café",
  normalizedUnit: "un",
  lastUnitPrice: 20,
  minUnitPrice: 18,
  maxUnitPrice: 22,
  totalQuantityBought: 3,
  totalSpent: 60,
  purchaseCount: 3,
  lastPurchasedAt: "2026-12-01T12:00:00.000Z",
};

describe("comparePriceWithHistory", () => {
  it("returns the signed change against the last purchase", () => {
    expect(comparePriceWithHistory(cafe, "un", 23)?.percent).toBe(15);
    expect(comparePriceWithHistory(cafe, "un", 18)?.percent).toBe(-10);
  });

  it("keeps the last price but no change while the price is missing", () => {
    expect(comparePriceWithHistory(cafe, "un", 0)).toEqual({
      lastPrice: 20,
      percent: null,
    });
  });

  it("does not compare different units or a history without price", () => {
    expect(comparePriceWithHistory(cafe, "kg", 23)).toBeNull();
    expect(
      comparePriceWithHistory({ ...cafe, lastUnitPrice: 0 }, "un", 23)
    ).toBeNull();
    expect(comparePriceWithHistory(undefined, "un", 23)).toBeNull();
  });
});

describe("parseDecimalInput", () => {
  it.each([
    ["6,50", 6.5],
    ["6.5", 6.5],
    ["1.234,56", 1234.56],
    ["1.234", 1234],
    ["", 0],
    ["abc", 0],
    ["-3", 0],
  ])("parses %s as %d", (raw, expected) => {
    expect(parseDecimalInput(raw)).toBe(expected);
  });
});
