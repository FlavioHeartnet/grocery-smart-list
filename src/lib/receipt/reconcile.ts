import type {
  ReceiptReconciliation,
  ShoppingItem,
  UnitType,
} from "@/types/grocery";

export type ReconciliationMatchStatus =
  | "matched"
  | "price_diff"
  | "qty_diff"
  | "missing_in_list"
  | "missing_in_receipt";

export interface ReceiptLineItemInput {
  name: string;
  brand?: string;
  quantity: number;
  unit: UnitType;
  unitPrice: number;
  totalPrice: number;
  rawLine?: string;
}

export interface ReceiptOcrInput {
  supermarketName?: string;
  date?: string;
  items: ReceiptLineItemInput[];
  receiptTotal: number;
  confidence?: number;
  notes?: string;
}

export interface ReconciliationRow {
  id: string;
  status: ReconciliationMatchStatus;
  listItem?: ShoppingItem;
  receiptItem?: ReceiptLineItemInput;
  priceDelta: number;
  qtyDelta?: number;
  similarityScore: number;
}

export interface ReconciliationReport {
  rows: ReconciliationRow[];
  receiptSupermarketName?: string;
  receiptDate?: string;
  listTotal: number;
  receiptTotal: number;
  delta: number;
  matchedCount: number;
  discrepancyCount: number;
  missingInListCount: number;
  missingInReceiptCount: number;
}

const STOPWORDS = new Set([
  "de",
  "da",
  "do",
  "das",
  "dos",
  "e",
  "com",
  "sem",
  "un",
  "kg",
  "g",
  "l",
  "ml",
  "pct",
  "lata",
  "caixa",
  "pacote",
]);

const MIN_SIMILARITY_THRESHOLD = 0.35;
const QTY_TOLERANCE = 0.02;
const PRICE_TOLERANCE = 0.05;

const STATUS_SORT_ORDER: Record<ReconciliationMatchStatus, number> = {
  price_diff: 0,
  qty_diff: 1,
  missing_in_list: 2,
  missing_in_receipt: 3,
  matched: 4,
};

function round2(value: number): number {
  if (!Number.isFinite(value)) return 0;
  const rounded = Math.round((value + Number.EPSILON) * 100) / 100;
  return rounded === 0 ? 0 : rounded;
}

function round3(value: number): number {
  if (!Number.isFinite(value)) return 0;
  const rounded = Math.round((value + Number.EPSILON) * 1000) / 1000;
  return rounded === 0 ? 0 : rounded;
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

function normalizeAndTokenize(text: string): string[] {
  const normalized = text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

  if (!normalized) return [];

  const unique = new Set<string>();
  for (const token of normalized.split(/\s+/)) {
    if (!token || STOPWORDS.has(token)) continue;
    unique.add(token);
  }
  return Array.from(unique);
}

function isOrderedSubsequence(short: string, long: string): boolean {
  let i = 0;
  for (let j = 0; j < long.length && i < short.length; j++) {
    if (short[i] === long[j]) {
      i++;
    }
  }
  return i === short.length;
}

function tokenMatchScore(a: string, b: string): number {
  if (a === b) return 1;

  const short = a.length <= b.length ? a : b;
  const long = a.length <= b.length ? b : a;

  if (short.length < 3) return 0;

  // Prefix matching for common PT-BR receipt abbreviations (e.g., "cond" -> "condensado")
  if (long.startsWith(short)) {
    return 0.8 + 0.15 * (short.length / long.length);
  }

  // Consonant/subsequence abbreviation matching (e.g., "qjo" -> "queijo")
  if (
    short[0] === long[0] &&
    short.length < long.length &&
    short.length / long.length >= 0.35 &&
    isOrderedSubsequence(short, long)
  ) {
    return 0.72;
  }

  return 0;
}

function computeBrandBonus(
  listItem: ShoppingItem,
  receiptItem: ReceiptLineItemInput,
  receiptTokens: string[]
): number {
  if (!listItem.brand) return 0;
  const listBrandTokens = normalizeAndTokenize(listItem.brand);
  if (listBrandTokens.length === 0) return 0;

  const targetTokens = receiptItem.brand
    ? normalizeAndTokenize(`${receiptItem.brand} ${receiptItem.name}`)
    : receiptTokens;

  if (targetTokens.length === 0) return 0;

  let matched = 0;
  for (const brandToken of listBrandTokens) {
    let best = 0;
    for (const targetToken of targetTokens) {
      const score = tokenMatchScore(brandToken, targetToken);
      if (score > best) best = score;
    }
    if (best >= 0.8) matched++;
  }

  return matched === listBrandTokens.length ? 0.08 : 0;
}

function computeItemSimilarity(
  listItem: ShoppingItem,
  receiptItem: ReceiptLineItemInput
): number {
  const listText = [listItem.name, listItem.canonicalName, listItem.brand]
    .filter(Boolean)
    .join(" ");
  const receiptText = [receiptItem.name, receiptItem.brand]
    .filter(Boolean)
    .join(" ");

  const listTokens = normalizeAndTokenize(listText);
  const receiptTokens = normalizeAndTokenize(receiptText);

  if (listTokens.length === 0 || receiptTokens.length === 0) {
    return 0;
  }

  let listMatchSum = 0;
  for (const lt of listTokens) {
    let best = 0;
    for (const rt of receiptTokens) {
      const score = tokenMatchScore(lt, rt);
      if (score > best) best = score;
    }
    listMatchSum += best;
  }

  let receiptMatchSum = 0;
  for (const rt of receiptTokens) {
    let best = 0;
    for (const lt of listTokens) {
      const score = tokenMatchScore(rt, lt);
      if (score > best) best = score;
    }
    receiptMatchSum += best;
  }

  const recall = listMatchSum / listTokens.length;
  const precision = receiptMatchSum / receiptTokens.length;
  if (recall + precision === 0) return 0;

  let score = (2 * precision * recall) / (precision + recall);

  // Apply small disambiguation bonuses only when there is a meaningful text match
  if (score > 0) {
    score += computeBrandBonus(listItem, receiptItem, receiptTokens);

    if (listItem.totalPrice > 0 && receiptItem.totalPrice > 0) {
      const maxPrice = Math.max(listItem.totalPrice, receiptItem.totalPrice);
      const relDiff =
        Math.abs(listItem.totalPrice - receiptItem.totalPrice) / maxPrice;
      if (relDiff <= 0.1) {
        score += 0.05;
      }
    }
  }

  return Math.round(clamp(score, 0, 1) * 10000) / 10000;
}

function getUnitDimension(unit: UnitType): "mass" | "volume" | "count" {
  switch (unit) {
    case "kg":
    case "g":
      return "mass";
    case "l":
    case "ml":
      return "volume";
    default:
      return "count";
  }
}

function toBaseDimensionQuantity(quantity: number, unit: UnitType): number {
  switch (unit) {
    case "g":
    case "ml":
      return quantity / 1000;
    default:
      return quantity;
  }
}

function computeComparableQtyDelta(
  listItem: ShoppingItem,
  receiptItem: ReceiptLineItemInput
): number {
  const listDim = getUnitDimension(listItem.unit);
  const receiptDim = getUnitDimension(receiptItem.unit);

  if (listDim === receiptDim && (listDim === "mass" || listDim === "volume")) {
    const listBase = toBaseDimensionQuantity(listItem.quantity, listItem.unit);
    const receiptBase = toBaseDimensionQuantity(
      receiptItem.quantity,
      receiptItem.unit
    );
    return round3(receiptBase - listBase);
  }

  return round3(receiptItem.quantity - listItem.quantity);
}

/**
 * Reconciles a shopping list against OCR-parsed receipt items using PT-BR token
 * similarity and greedy 1-to-1 bipartite matching.
 */
export function reconcileReceipt(
  listItems: ShoppingItem[],
  receipt: ReceiptOcrInput
): ReconciliationReport {
  const candidates: Array<{
    listIdx: number;
    receiptIdx: number;
    score: number;
    absPriceDiff: number;
  }> = [];

  for (let li = 0; li < listItems.length; li++) {
    for (let ri = 0; ri < receipt.items.length; ri++) {
      const score = computeItemSimilarity(listItems[li], receipt.items[ri]);
      if (score >= MIN_SIMILARITY_THRESHOLD) {
        candidates.push({
          listIdx: li,
          receiptIdx: ri,
          score,
          absPriceDiff: Math.abs(
            listItems[li].totalPrice - receipt.items[ri].totalPrice
          ),
        });
      }
    }
  }

  candidates.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return a.absPriceDiff - b.absPriceDiff;
  });

  const matchedListIndices = new Set<number>();
  const matchedReceiptIndices = new Set<number>();
  const rows: ReconciliationRow[] = [];

  for (const candidate of candidates) {
    if (
      matchedListIndices.has(candidate.listIdx) ||
      matchedReceiptIndices.has(candidate.receiptIdx)
    ) {
      continue;
    }

    matchedListIndices.add(candidate.listIdx);
    matchedReceiptIndices.add(candidate.receiptIdx);

    const listItem = listItems[candidate.listIdx];
    const receiptItem = receipt.items[candidate.receiptIdx];

    const qtyDelta = computeComparableQtyDelta(listItem, receiptItem);
    const priceDelta = round2(receiptItem.totalPrice - listItem.totalPrice);

    const qtyDiff = Math.abs(qtyDelta) > QTY_TOLERANCE;
    const priceDiff = Math.abs(priceDelta) > PRICE_TOLERANCE;

    let status: ReconciliationMatchStatus;
    if (!qtyDiff && !priceDiff) {
      status = "matched";
    } else if (qtyDiff) {
      status = "qty_diff";
    } else {
      status = "price_diff";
    }

    rows.push({
      id: `pair-${listItem.id}-${candidate.receiptIdx}`,
      status,
      listItem,
      receiptItem,
      priceDelta,
      qtyDelta,
      similarityScore: candidate.score,
    });
  }

  for (let ri = 0; ri < receipt.items.length; ri++) {
    if (matchedReceiptIndices.has(ri)) continue;
    const receiptItem = receipt.items[ri];
    rows.push({
      id: `missing-in-list-${ri}`,
      status: "missing_in_list",
      receiptItem,
      priceDelta: round2(receiptItem.totalPrice),
      similarityScore: 0,
    });
  }

  for (let li = 0; li < listItems.length; li++) {
    if (matchedListIndices.has(li)) continue;
    const listItem = listItems[li];
    rows.push({
      id: `missing-in-receipt-${listItem.id}`,
      status: "missing_in_receipt",
      listItem,
      priceDelta: round2(-listItem.totalPrice),
      similarityScore: 0,
    });
  }

  rows.sort((a, b) => STATUS_SORT_ORDER[a.status] - STATUS_SORT_ORDER[b.status]);

  const listTotal = round2(
    listItems.reduce((sum, item) => sum + item.totalPrice, 0)
  );
  const receiptTotal = round2(receipt.receiptTotal);
  const delta = round2(receiptTotal - listTotal);

  let matchedCount = 0;
  let discrepancyCount = 0;
  let missingInListCount = 0;
  let missingInReceiptCount = 0;

  for (const row of rows) {
    if (row.status === "matched") {
      matchedCount++;
    } else {
      discrepancyCount++;
      if (row.status === "missing_in_list") missingInListCount++;
      if (row.status === "missing_in_receipt") missingInReceiptCount++;
    }
  }

  return {
    rows,
    receiptSupermarketName: receipt.supermarketName,
    receiptDate: receipt.date,
    listTotal,
    receiptTotal,
    delta,
    matchedCount,
    discrepancyCount,
    missingInListCount,
    missingInReceiptCount,
  };
}

/**
 * Builds a Firestore-rules-compliant ReceiptReconciliation summary from a
 * ReconciliationReport.
 */
export function buildReceiptReconciliationSummary(
  report: ReconciliationReport,
  options?: { applied?: boolean; notes?: string }
): ReceiptReconciliation {
  const isFullyReconciled =
    report.discrepancyCount === 0 && Math.abs(report.delta) <= PRICE_TOLERANCE;
  const status: ReceiptReconciliation["status"] = isFullyReconciled
    ? options?.applied
      ? "applied"
      : "matched"
    : "discrepancies";

  const summary: ReceiptReconciliation = {
    status,
    receiptTotal: clamp(round2(report.receiptTotal), 0, 10_000_000),
    listTotal: clamp(round2(report.listTotal), 0, 10_000_000),
    delta: clamp(round2(report.delta), -10_000_000, 10_000_000),
    matchedCount: clamp(Math.trunc(report.matchedCount), 0, 10_000),
    discrepancyCount: clamp(Math.trunc(report.discrepancyCount), 0, 10_000),
    reconciledAt: new Date().toISOString(),
  };

  const trimmedSupermarket = report.receiptSupermarketName?.trim();
  if (trimmedSupermarket) {
    summary.supermarketName = trimmedSupermarket.slice(0, 120);
  }

  const trimmedNotes = options?.notes?.trim();
  if (trimmedNotes) {
    summary.notes = trimmedNotes.slice(0, 1000);
  }

  return summary;
}
