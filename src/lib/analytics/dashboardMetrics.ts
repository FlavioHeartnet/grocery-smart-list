import { extractBrazilDateKey, formatDateBR } from "@/lib/normalization";
import type {
  NormalizedUnit,
  PriceHistoryEntry,
  ProductSummary,
  ShoppingTrip,
} from "@/types/grocery";

export interface DashboardSummaryKpis {
  totalSpent: number;
  completedTripCount: number;
  averageTicket: number;
  currentMonthSpent: number;
}

export interface SpendingByDayPoint {
  dateKey: string;
  label: string;
  totalAmount: number;
  tripCount: number;
  itemCount: number;
  supermarkets: string[];
}

export interface PriceEvolutionPoint {
  date: string;
  label: string;
  normalizedUnitPrice: number;
  unitPrice: number;
  brand?: string;
  supermarketName?: string;
  itemName: string;
}

export interface PriceEvolutionSeries {
  points: PriceEvolutionPoint[];
  availableBrands: string[];
  minPrice: number | null;
  maxPrice: number | null;
  latestPrice: number | null;
  percentChange: number | null;
  normalizedUnit: NormalizedUnit;
  hasMixedUnits?: boolean;
}

function roundCurrency(value: number): number {
  return Math.round(value * 100) / 100;
}

function extractDateKey(isoDate: string): string {
  return extractBrazilDateKey(isoDate);
}

/**
 * Computes headline dashboard KPIs from completed trips only.
 */
export function computeSummaryKpis(
  trips: ShoppingTrip[],
  referenceDate: Date = new Date()
): DashboardSummaryKpis {
  const completedTrips = trips.filter((trip) => trip.status === "completed");
  const completedTripCount = completedTrips.length;

  if (completedTripCount === 0) {
    return {
      totalSpent: 0,
      completedTripCount: 0,
      averageTicket: 0,
      currentMonthSpent: 0,
    };
  }

  const currentYearMonth = extractBrazilDateKey(
    referenceDate.toISOString()
  ).slice(0, 7);
  let totalRaw = 0;
  let currentMonthRaw = 0;

  for (const trip of completedTrips) {
    const amount = Number.isFinite(trip.totalAmount) ? trip.totalAmount : 0;
    totalRaw += amount;
    const dateKey = extractDateKey(trip.completedAt ?? trip.startedAt);
    if (dateKey.slice(0, 7) === currentYearMonth) {
      currentMonthRaw += amount;
    }
  }

  const totalSpent = roundCurrency(totalRaw);
  const averageTicket = roundCurrency(totalSpent / completedTripCount);
  const currentMonthSpent = roundCurrency(currentMonthRaw);

  return {
    totalSpent,
    completedTripCount,
    averageTicket,
    currentMonthSpent,
  };
}

/**
 * Aggregates completed shopping trips by calendar day, sorted chronologically.
 */
export function computeSpendingByDay(
  trips: ShoppingTrip[]
): SpendingByDayPoint[] {
  const completedTrips = trips.filter((trip) => trip.status === "completed");
  const byDay = new Map<
    string,
    {
      totalAmount: number;
      tripCount: number;
      itemCount: number;
      supermarkets: string[];
      seenMarkets: Set<string>;
    }
  >();

  for (const trip of completedTrips) {
    const dateKey = extractDateKey(trip.completedAt ?? trip.startedAt);
    let bucket = byDay.get(dateKey);
    if (!bucket) {
      bucket = {
        totalAmount: 0,
        tripCount: 0,
        itemCount: 0,
        supermarkets: [],
        seenMarkets: new Set(),
      };
      byDay.set(dateKey, bucket);
    }

    bucket.totalAmount += Number.isFinite(trip.totalAmount) ? trip.totalAmount : 0;
    bucket.tripCount += 1;
    bucket.itemCount += Number.isFinite(trip.itemCount) ? trip.itemCount : 0;

    const market = trip.supermarketName?.trim();
    if (market) {
      const normalizedMarket = market.toLowerCase();
      if (!bucket.seenMarkets.has(normalizedMarket)) {
        bucket.seenMarkets.add(normalizedMarket);
        bucket.supermarkets.push(market);
      }
    }
  }

  return Array.from(byDay.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([dateKey, bucket]) => ({
      dateKey,
      label: formatDateBR(dateKey),
      totalAmount: roundCurrency(bucket.totalAmount),
      tripCount: bucket.tripCount,
      itemCount: bucket.itemCount,
      supermarkets: bucket.supermarkets,
    }));
}

/**
 * Ranks products by highest maxUnitPrice, tie-breaking by lastUnitPrice.
 */
export function computeTopExpensiveProducts(
  products: ProductSummary[],
  limit = 5
): ProductSummary[] {
  return [...products]
    .sort((a, b) => {
      if (b.maxUnitPrice !== a.maxUnitPrice) {
        return b.maxUnitPrice - a.maxUnitPrice;
      }
      if (b.lastUnitPrice !== a.lastUnitPrice) {
        return b.lastUnitPrice - a.lastUnitPrice;
      }
      return a.canonicalName.localeCompare(b.canonicalName, "pt-BR");
    })
    .slice(0, Math.max(0, limit));
}

/**
 * Ranks products by purchaseCount desc, then totalSpent desc.
 */
export function computeMostRelevantProducts(
  products: ProductSummary[],
  limit = 5
): ProductSummary[] {
  return [...products]
    .sort((a, b) => {
      if (b.purchaseCount !== a.purchaseCount) {
        return b.purchaseCount - a.purchaseCount;
      }
      if (b.totalSpent !== a.totalSpent) {
        return b.totalSpent - a.totalSpent;
      }
      return a.canonicalName.localeCompare(b.canonicalName, "pt-BR");
    })
    .slice(0, Math.max(0, limit));
}

/**
 * Builds a chronologically sorted normalized price evolution series with optional brand filtering.
 */
export function buildPriceEvolutionSeries(
  entries: PriceHistoryEntry[],
  brandFilter?: string
): PriceEvolutionSeries {
  const pricedEntries = entries.filter(
    (entry) =>
      Number.isFinite(entry.normalizedUnitPrice) &&
      entry.normalizedUnitPrice > 0
  );

  const brandMap = new Map<string, string>();
  for (const entry of pricedEntries) {
    const trimmedBrand = entry.brand?.trim();
    if (trimmedBrand) {
      const key = trimmedBrand.toLowerCase();
      if (!brandMap.has(key)) {
        brandMap.set(key, trimmedBrand);
      }
    }
  }
  const availableBrands = Array.from(brandMap.values()).sort((a, b) =>
    a.localeCompare(b, "pt-BR")
  );

  const normalizedFilter = brandFilter?.trim().toLowerCase();
  const shouldFilterBrand =
    Boolean(normalizedFilter) && normalizedFilter !== "all";

  const filtered = shouldFilterBrand
    ? pricedEntries.filter(
        (entry) => entry.brand?.trim().toLowerCase() === normalizedFilter
      )
    : pricedEntries;

  const sorted = [...filtered].sort((a, b) => a.date.localeCompare(b.date));

  const normalizedUnit: NormalizedUnit =
    sorted[sorted.length - 1]?.normalizedUnit ??
    entries[0]?.normalizedUnit ??
    "un";

  const hasMixedUnits = sorted.some(
    (entry) => entry.normalizedUnit !== normalizedUnit
  );
  const unitConsistent = hasMixedUnits
    ? sorted.filter((entry) => entry.normalizedUnit === normalizedUnit)
    : sorted;

  const points: PriceEvolutionPoint[] = unitConsistent.map((entry) => ({
    date: entry.date,
    label: formatDateBR(entry.date),
    normalizedUnitPrice: entry.normalizedUnitPrice,
    unitPrice: entry.unitPrice,
    ...(entry.brand?.trim() ? { brand: entry.brand.trim() } : {}),
    ...(entry.supermarketName?.trim()
      ? { supermarketName: entry.supermarketName.trim() }
      : {}),
    itemName: entry.itemName,
  }));

  if (points.length === 0) {
    return {
      points: [],
      availableBrands,
      minPrice: null,
      maxPrice: null,
      latestPrice: null,
      percentChange: null,
      normalizedUnit,
      hasMixedUnits,
    };
  }

  let minPrice = points[0].normalizedUnitPrice;
  let maxPrice = points[0].normalizedUnitPrice;

  for (const point of points) {
    if (point.normalizedUnitPrice < minPrice) {
      minPrice = point.normalizedUnitPrice;
    }
    if (point.normalizedUnitPrice > maxPrice) {
      maxPrice = point.normalizedUnitPrice;
    }
  }

  const firstPrice = points[0].normalizedUnitPrice;
  const latestPrice = points[points.length - 1].normalizedUnitPrice;

  const percentChange =
    points.length >= 2 && firstPrice > 0
      ? Math.round(((latestPrice - firstPrice) / firstPrice) * 1000) / 10
      : null;

  return {
    points,
    availableBrands,
    minPrice,
    maxPrice,
    latestPrice,
    percentChange,
    normalizedUnit,
    hasMixedUnits,
  };
}
