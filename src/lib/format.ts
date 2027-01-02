import { formatBRL } from "@/lib/normalization";
import type { NormalizedUnit, ProductSummary, UnitType } from "@/types/grocery";

export const UNIT_OPTIONS: { value: UnitType; label: string }[] = [
  { value: "un", label: "un" },
  { value: "kg", label: "kg" },
  { value: "g", label: "g" },
  { value: "l", label: "L" },
  { value: "ml", label: "ml" },
  { value: "pct", label: "pct" },
];

/** Parses a pt-BR decimal typed by hand ("6,50", "1.234,56", "6.5"). Invalid input is 0. */
export function parseDecimalInput(raw: string): number {
  const trimmed = raw.trim();
  if (!trimmed) return 0;

  let normalized: string;
  if (trimmed.includes(".") && trimmed.includes(",")) {
    normalized = trimmed.replace(/\./g, "").replace(",", ".");
  } else if (/^[1-9]\d{0,2}(\.\d{3})+$/.test(trimmed)) {
    normalized = trimmed.replace(/\./g, "");
  } else {
    normalized = trimmed.replace(",", ".");
  }

  const parsed = Number.parseFloat(normalized);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
}

export function formatInputDecimal(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return "";
  return value.toFixed(2).replace(".", ",");
}

export function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

export function formatQuantity(qty: number): string {
  if (!Number.isFinite(qty)) return "1";
  return Number.isInteger(qty)
    ? String(qty)
    : qty.toLocaleString("pt-BR", { maximumFractionDigits: 3 });
}

export function formatUnit(unit: UnitType | NormalizedUnit): string {
  return unit === "l" ? "L" : unit;
}

export function formatItemCount(count: number): string {
  return count === 1 ? "1 item" : `${count} itens`;
}

export interface PriceComparison {
  /** Price per normalized unit paid on the last finished trip. */
  lastPrice: number;
  /** Signed change in percent, rounded. Null while there is no current price. */
  percent: number | null;
}

/**
 * Compares a price on the shelf with the last finished purchase of the same
 * product. Returns null when the units differ or there is no usable history.
 */
export function comparePriceWithHistory(
  product: ProductSummary | undefined,
  normalizedUnit: NormalizedUnit,
  normalizedUnitPrice: number
): PriceComparison | null {
  if (
    !product ||
    product.normalizedUnit !== normalizedUnit ||
    !(product.lastUnitPrice > 0)
  ) {
    return null;
  }
  return {
    lastPrice: product.lastUnitPrice,
    percent:
      normalizedUnitPrice > 0
        ? Math.round(
            ((normalizedUnitPrice - product.lastUnitPrice) /
              product.lastUnitPrice) *
              100
          )
        : null,
  };
}

export function formatPricePerUnit(price: number, unit: NormalizedUnit): string {
  return `${formatBRL(price)}/${formatUnit(unit)}`;
}
