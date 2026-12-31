import type { NormalizedUnit, UnitType } from "@/types/grocery";

export const BRAZIL_TIMEZONE = "America/Sao_Paulo";

const brlFormatter = new Intl.NumberFormat("pt-BR", {
  style: "currency",
  currency: "BRL",
});

const dateBRFormatter = new Intl.DateTimeFormat("pt-BR", {
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  timeZone: BRAZIL_TIMEZONE,
});

const brazilDateKeyFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: BRAZIL_TIMEZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/**
 * Converts a product name into a normalized ASCII slug suitable as a Firestore document ID.
 */
export function slugifyCanonicalKey(name: string): string {
  return name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function resolveNormalizedUnit(unit: UnitType): {
  normalizedUnit: NormalizedUnit;
  divisor: number;
} {
  switch (unit) {
    case "kg":
      return { normalizedUnit: "kg", divisor: 1 };
    case "g":
      return { normalizedUnit: "kg", divisor: 1000 };
    case "l":
      return { normalizedUnit: "l", divisor: 1 };
    case "ml":
      return { normalizedUnit: "l", divisor: 1000 };
    case "un":
    case "pct":
    default:
      return { normalizedUnit: "un", divisor: 1 };
  }
}

/**
 * Computes the price normalized to R$/kg, R$/l, or R$/un for apples-to-apples comparisons.
 */
export function computeNormalizedUnitPrice(
  quantity: number,
  unit: UnitType,
  totalPrice: number
): { normalizedUnitPrice: number; normalizedUnit: NormalizedUnit } {
  const { normalizedUnit, divisor } = resolveNormalizedUnit(unit);

  if (
    !Number.isFinite(quantity) ||
    quantity <= 0 ||
    !Number.isFinite(totalPrice) ||
    totalPrice <= 0
  ) {
    return { normalizedUnitPrice: 0, normalizedUnit };
  }

  const normalizedQuantity = quantity / divisor;
  const rawPrice = totalPrice / normalizedQuantity;
  const normalizedUnitPrice = Math.round(rawPrice * 100) / 100;

  return { normalizedUnitPrice, normalizedUnit };
}

/**
 * Formats a numeric amount as Brazilian Real currency (pt-BR).
 */
export function formatBRL(value: number): string {
  const safeValue = Number.isFinite(value) ? value : 0;
  return brlFormatter.format(safeValue);
}

/**
 * Extracts a YYYY-MM-DD calendar date key in Brazil timezone (America/Sao_Paulo).
 * Date-only YYYY-MM-DD strings are returned verbatim (timezone-neutral).
 */
export function extractBrazilDateKey(isoOrDate: string): string {
  const trimmed = isoOrDate.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return trimmed;
  }

  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) {
    return trimmed;
  }

  return brazilDateKeyFormatter.format(parsed);
}

/**
 * Formats an ISO date or YYYY-MM-DD string as dd/mm/yyyy in pt-BR (America/Sao_Paulo).
 */
export function formatDateBR(isoDate: string): string {
  const dateOnlyMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate.trim());
  if (dateOnlyMatch) {
    const [, year, month, day] = dateOnlyMatch;
    return `${day}/${month}/${year}`;
  }

  const parsed = new Date(isoDate);
  if (Number.isNaN(parsed.getTime())) {
    return isoDate;
  }

  return dateBRFormatter.format(parsed);
}
