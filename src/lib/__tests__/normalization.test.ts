import { describe, expect, it } from "vitest";
import {
  BRAZIL_TIMEZONE,
  computeNormalizedUnitPrice,
  extractBrazilDateKey,
  formatBRL,
  formatDateBR,
  slugifyCanonicalKey,
} from "@/lib/normalization";

describe("slugifyCanonicalKey", () => {
  it("strips accents, lowercases, trims, and collapses whitespace and punctuation", () => {
    expect(slugifyCanonicalKey("Leite Condensado Moça")).toBe(
      "leite-condensado-moca"
    );
    expect(slugifyCanonicalKey("  Açúcar, Refinado — 1kg!  ")).toBe(
      "acucar-refinado-1kg"
    );
    expect(slugifyCanonicalKey("Pão de Queijo (Congelado)")).toBe(
      "pao-de-queijo-congelado"
    );
  });
});

describe("computeNormalizedUnitPrice", () => {
  it("computes price per kg for kg and g", () => {
    expect(computeNormalizedUnitPrice(0.5, "kg", 22)).toEqual({
      normalizedUnitPrice: 44,
      normalizedUnit: "kg",
    });
    expect(computeNormalizedUnitPrice(500, "g", 22)).toEqual({
      normalizedUnitPrice: 44,
      normalizedUnit: "kg",
    });
  });

  it("computes price per liter for l and ml", () => {
    expect(computeNormalizedUnitPrice(500, "ml", 4.5)).toEqual({
      normalizedUnitPrice: 9,
      normalizedUnit: "l",
    });
    expect(computeNormalizedUnitPrice(2, "l", 15)).toEqual({
      normalizedUnitPrice: 7.5,
      normalizedUnit: "l",
    });
  });

  it("computes price per unit for un and pct", () => {
    expect(computeNormalizedUnitPrice(2, "un", 13)).toEqual({
      normalizedUnitPrice: 6.5,
      normalizedUnit: "un",
    });
    expect(computeNormalizedUnitPrice(3, "pct", 18)).toEqual({
      normalizedUnitPrice: 6,
      normalizedUnit: "un",
    });
  });

  it("safely guards against zero or negative quantities", () => {
    expect(computeNormalizedUnitPrice(0, "un", 10)).toEqual({
      normalizedUnitPrice: 0,
      normalizedUnit: "un",
    });
    expect(computeNormalizedUnitPrice(-1, "g", 10)).toEqual({
      normalizedUnitPrice: 0,
      normalizedUnit: "kg",
    });
  });
});

describe("formatBRL", () => {
  it("formats currency values in pt-BR BRL format", () => {
    const formatted = formatBRL(1234.56);
    expect(formatted).toContain("R$");
    expect(formatted).toContain("1.234,56");

    const halfFormatted = formatBRL(1234.5);
    expect(halfFormatted).toContain("R$");
    expect(halfFormatted).toContain("1.234,50");
  });
});

describe("extractBrazilDateKey", () => {
  it("uses America/Sao_Paulo timezone for full ISO timestamps and preserves date-only strings", () => {
    expect(BRAZIL_TIMEZONE).toBe("America/Sao_Paulo");
    // 2027-01-01T00:30:00.000Z is 2026-12-31 21:30 in Brazil (BRT, UTC-3)
    expect(extractBrazilDateKey("2027-01-01T00:30:00.000Z")).toBe("2026-12-31");
    expect(extractBrazilDateKey("2026-03-05")).toBe("2026-03-05");
  });
});

describe("formatDateBR", () => {
  it("formats ISO dates as dd/mm/yyyy in pt-BR using Brazil timezone", () => {
    expect(formatDateBR("2026-12-31T12:00:00.000Z")).toBe("31/12/2026");
    // 2027-01-01T00:30:00.000Z is 2026-12-31 21:30 BRT
    expect(formatDateBR("2027-01-01T00:30:00.000Z")).toBe("31/12/2026");
    expect(formatDateBR("2026-03-05")).toBe("05/03/2026");
  });
});
