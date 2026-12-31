import {
  computeNormalizedUnitPrice,
  slugifyCanonicalKey,
} from "@/lib/normalization";
import type { ExistingProductRef } from "@/lib/voice/schema";
import type { ParsedVoiceItem, UnitType } from "@/types/grocery";

const NUMBER_WORDS: Record<string, number> = {
  meio: 0.5,
  meia: 0.5,
  um: 1,
  uma: 1,
  dois: 2,
  duas: 2,
  tres: 3,
  três: 3,
  quatro: 4,
  cinco: 5,
  seis: 6,
  sete: 7,
  oito: 8,
  nove: 9,
  dez: 10,
  onze: 11,
  doze: 12,
};

const UNIT_ALIASES: Record<string, UnitType> = {
  kg: "kg",
  kilo: "kg",
  kilos: "kg",
  quilo: "kg",
  quilos: "kg",
  g: "g",
  gr: "g",
  grama: "g",
  gramas: "g",
  l: "l",
  lt: "l",
  lts: "l",
  litro: "l",
  litros: "l",
  ml: "ml",
  mililitro: "ml",
  mililitros: "ml",
  pct: "pct",
  pcts: "pct",
  pacote: "pct",
  pacotes: "pct",
  un: "un",
  und: "un",
  unid: "un",
  unidade: "un",
  unidades: "un",
};

const LOWERCASE_CONNECTORS = new Set([
  "de",
  "da",
  "do",
  "das",
  "dos",
  "e",
  "com",
  "sem",
  "em",
  "no",
  "na",
  "para",
]);

type PriceMode = "unit" | "total" | "ambiguous";

interface ExtractedPrice {
  amount: number;
  mode: PriceMode;
  remaining: string;
}

interface ExtractedQuantity {
  quantity: number;
  unit: UnitType;
  remaining: string;
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function normalizeAsciiLower(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

function singularizePortugueseToken(token: string): string {
  const normalized = normalizeAsciiLower(token).replace(/[^a-z0-9]/g, "");
  if (normalized.length <= 3) {
    return normalized;
  }
  if (normalized.endsWith("oes") || normalized.endsWith("aes")) {
    return `${normalized.slice(0, -3)}ao`;
  }
  if (normalized.endsWith("ais") && normalized.length > 4) {
    return `${normalized.slice(0, -3)}al`;
  }
  if (normalized.endsWith("eis") && normalized.length > 4) {
    return `${normalized.slice(0, -3)}el`;
  }
  if (normalized.endsWith("ns")) {
    return `${normalized.slice(0, -2)}m`;
  }
  if (
    (normalized.endsWith("res") || normalized.endsWith("zes")) &&
    normalized.length > 4
  ) {
    return normalized.slice(0, -2);
  }
  if (normalized.endsWith("s") && !normalized.endsWith("ss")) {
    return normalized.slice(0, -1);
  }
  return normalized;
}

function classifyPriceMode(
  prefix: string | undefined,
  suffix: string | undefined
): PriceMode {
  const normSuffix = suffix ? normalizeAsciiLower(suffix).trim() : "";
  const normPrefix = prefix ? normalizeAsciiLower(prefix).trim() : "";

  if (
    normSuffix.includes("cada") ||
    normSuffix.includes("unidade") ||
    normSuffix.includes("quilo") ||
    normSuffix.includes("kilo") ||
    normSuffix.includes("litro") ||
    normSuffix.includes("pacote") ||
    /\b(kg|l)\b/.test(normSuffix)
  ) {
    return "unit";
  }

  if (
    normPrefix === "por" ||
    normSuffix.includes("total") ||
    normSuffix.includes("tudo")
  ) {
    return "total";
  }

  return "ambiguous";
}

function parseNumericToken(token: string): number | null {
  const lower = token.toLowerCase();
  if (lower in NUMBER_WORDS) {
    return NUMBER_WORDS[lower];
  }
  const normalized = lower.replace(",", ".");
  const parsed = Number.parseFloat(normalized);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

function removeSpan(text: string, start: number, end: number): string {
  return `${text.slice(0, start)} ${text.slice(end)}`
    .replace(/\s+/g, " ")
    .trim();
}

const TOKEN_START = "(?:^|[\\s,.;:!?()\\-])";
const TOKEN_END = "(?=$|[\\s,.;:!?()\\-])";

const PRICE_SUFFIX =
  "(?:\\s*(cada(?:\\s+um(?:a)?)?|a\\s+unidade|por\\s+(?:quilo|kilo|kg|litro|l|unidade|pacote)|o\\s+(?:quilo|kilo|kg|litro|l)|no\\s+total|total|tudo))?";

const UNIT_LOOKAHEAD =
  `(?!\\s*(?:kg|kilos?|quilos?|g|gr|gramas?|ml|mililitros?|l|lts?|litros?|pcts?|pacotes?|un|und|unid|unidades?)${TOKEN_END})`;

function extractPrice(input: string): ExtractedPrice {
  // Pattern 1: "6 e 50", "6 reais e 50 centavos", "por 6 e 50 cada"
  const spokenReaisCents = new RegExp(
    `(?:${TOKEN_START}(por|a|de)\\s+)?(?:r\\$\\s*)?(\\d+)\\s*(?:reais?\\s+)?e\\s+(\\d{1,2})(?:\\s*centavos?)?${PRICE_SUFFIX}${TOKEN_END}`,
    "i"
  );
  const m1 = spokenReaisCents.exec(input);
  if (m1 && m1.index !== undefined) {
    const reais = Number.parseInt(m1[2], 10);
    const centsRaw = m1[3];
    const cents =
      centsRaw.length === 1
        ? Number.parseInt(centsRaw, 10) * 10
        : Number.parseInt(centsRaw, 10);
    const amount = round2(reais + cents / 100);
    return {
      amount,
      mode: classifyPriceMode(m1[1], m1[4]),
      remaining: removeSpan(input, m1.index, m1.index + m1[0].length),
    };
  }

  // Pattern 2: Decimal currency like "15,90", "R$ 5,50 cada", "por 19.50"
  const decimalPrice = new RegExp(
    `(?:${TOKEN_START}(por|a)\\s+)?(?:r\\$\\s*)?(\\d+[.,]\\d{1,2})${UNIT_LOOKAHEAD}(?:\\s*reais?)?${PRICE_SUFFIX}${TOKEN_END}`,
    "i"
  );
  const m2 = decimalPrice.exec(input);
  if (m2 && m2.index !== undefined) {
    const amount = round2(Number.parseFloat(m2[2].replace(",", ".")));
    return {
      amount,
      mode: classifyPriceMode(m2[1], m2[3]),
      remaining: removeSpan(input, m2.index, m2.index + m2[0].length),
    };
  }

  // Pattern 3: Integer with explicit "reais" / "real" (e.g. "28 reais", "por 18 reais")
  const integerReais = new RegExp(
    `(?:${TOKEN_START}(por|a)\\s+)?(?:r\\$\\s*)?(\\d+)\\s*(?:reais|real)${PRICE_SUFFIX}${TOKEN_END}`,
    "i"
  );
  const m3 = integerReais.exec(input);
  if (m3 && m3.index !== undefined) {
    const amount = round2(Number.parseInt(m3[2], 10));
    return {
      amount,
      mode: classifyPriceMode(m3[1], m3[3]),
      remaining: removeSpan(input, m3.index, m3.index + m3[0].length),
    };
  }

  // Pattern 4: Integer preceded by "por"/"R$" or followed by "cada"
  const cuedInteger = new RegExp(
    `(?:${TOKEN_START}(por|a)\\s+(?:r\\$\\s*)?(\\d+)${UNIT_LOOKAHEAD}${PRICE_SUFFIX}${TOKEN_END}|(?:r\\$\\s*)(\\d+)${UNIT_LOOKAHEAD}${PRICE_SUFFIX}${TOKEN_END}|${TOKEN_START}(\\d+)${UNIT_LOOKAHEAD}\\s+(cada(?:\\s+um(?:a)?)?|a\\s+unidade)${TOKEN_END})`,
    "i"
  );
  const m4 = cuedInteger.exec(input);
  if (m4 && m4.index !== undefined) {
    const rawNum = m4[2] ?? m4[4] ?? m4[6];
    const prefix = m4[1];
    const suffix = m4[3] ?? m4[5] ?? m4[7];
    const amount = round2(Number.parseInt(rawNum, 10));
    return {
      amount,
      mode: classifyPriceMode(prefix, suffix),
      remaining: removeSpan(input, m4.index, m4.index + m4[0].length),
    };
  }

  return { amount: 0, mode: "ambiguous", remaining: input };
}

function extractQuantityAndUnit(input: string): ExtractedQuantity {
  const numberPart =
    "(meio|meia|um|uma|dois|duas|três|tres|quatro|cinco|seis|sete|oito|nove|dez|onze|doze|\\d+(?:[.,]\\d+)?)";
  const unitPart =
    "(kg|kilos?|quilos?|g|gr|gramas?|ml|mililitros?|l|lts?|litros?|pcts?|pacotes?|un|und|unid|unidades?)";

  // First look for explicit <quantity> <unit> (e.g., "5 quilos", "meio quilo de", "500g de", "3 pacotes de")
  const qtyWithUnitRegex = new RegExp(
    `${TOKEN_START}${numberPart}\\s*${unitPart}${TOKEN_END}(?:\\s+de${TOKEN_END})?`,
    "i"
  );
  const unitMatch = qtyWithUnitRegex.exec(input);
  if (unitMatch && unitMatch.index !== undefined) {
    const qty = parseNumericToken(unitMatch[1]);
    const unitKey = normalizeAsciiLower(unitMatch[2]);
    const mappedUnit = UNIT_ALIASES[unitKey];
    if (qty !== null && mappedUnit) {
      return {
        quantity: qty,
        unit: mappedUnit,
        remaining: removeSpan(
          input,
          unitMatch.index,
          unitMatch.index + unitMatch[0].length
        ),
      };
    }
  }

  // Fallback: leading quantity without unit (e.g., "dois leites condensados")
  const leadingQtyRegex = new RegExp(`^${numberPart}\\s+`, "i");
  const leadingMatch = leadingQtyRegex.exec(input);
  if (leadingMatch) {
    const qty = parseNumericToken(leadingMatch[1]);
    if (qty !== null) {
      return {
        quantity: qty,
        unit: "un",
        remaining: input.slice(leadingMatch[0].length).trim(),
      };
    }
  }

  return { quantity: 1, unit: "un", remaining: input };
}

function formatDisplayName(rawName: string): string {
  const cleaned = rawName
    .replace(/^[,.\-–—\s]+|[,.\-–—\s]+$/g, "")
    .replace(/^(?:de|da|do|das|dos|por)\s+/i, "")
    .replace(/\s+(?:de|da|do|por|a)$/i, "")
    .replace(/\s+/g, " ")
    .trim();

  if (!cleaned) {
    return "Item";
  }

  return cleaned
    .split(" ")
    .map((word, index) => {
      if (index > 0 && LOWERCASE_CONNECTORS.has(word.toLowerCase())) {
        return word.toLowerCase();
      }
      // Preserve words that already contain uppercase letters (e.g. "Ypê", "Moça", "UHT")
      if (/[A-ZÁÀÂÃÉÊÍÓÔÕÚÇ]/.test(word)) {
        return word;
      }
      return word.charAt(0).toUpperCase() + word.slice(1);
    })
    .join(" ");
}

export function matchExistingProduct(
  itemName: string,
  existingProducts?: ExistingProductRef[]
): {
  canonicalKey: string;
  canonicalName: string;
  brand?: string;
} {
  const defaultKey = slugifyCanonicalKey(itemName) || "item";
  if (!existingProducts || existingProducts.length === 0) {
    return { canonicalKey: defaultKey, canonicalName: itemName };
  }

  // Exact slug match first
  const exact = existingProducts.find((p) => p.canonicalKey === defaultKey);
  if (exact) {
    return {
      canonicalKey: exact.canonicalKey,
      canonicalName: exact.canonicalName,
    };
  }

  const originalWords = itemName.split(/\s+/).filter(Boolean);
  const itemSingularTokens = originalWords.map(singularizePortugueseToken);

  let bestMatch: ExistingProductRef | null = null;
  let bestScore = 0;
  let bestMatchedIndices = new Set<number>();

  for (const product of existingProducts) {
    const productTokens = product.canonicalName
      .split(/\s+/)
      .filter(Boolean)
      .map(singularizePortugueseToken)
      .filter((t) => t.length > 0 && !LOWERCASE_CONNECTORS.has(t));

    if (productTokens.length === 0) {
      continue;
    }

    const matchedIndices = new Set<number>();
    let allFound = true;
    for (const pt of productTokens) {
      const idx = itemSingularTokens.findIndex(
        (it, i) => !matchedIndices.has(i) && it === pt
      );
      if (idx === -1) {
        allFound = false;
        break;
      }
      matchedIndices.add(idx);
    }

    if (allFound && productTokens.length > bestScore) {
      bestScore = productTokens.length;
      bestMatch = product;
      bestMatchedIndices = matchedIndices;
    }
  }

  if (!bestMatch) {
    return { canonicalKey: defaultKey, canonicalName: itemName };
  }

  const leftoverWords = originalWords.filter(
    (word, idx) =>
      !bestMatchedIndices.has(idx) &&
      !LOWERCASE_CONNECTORS.has(word.toLowerCase())
  );
  const brand = leftoverWords.length > 0 ? leftoverWords.join(" ") : undefined;

  return {
    canonicalKey: bestMatch.canonicalKey,
    canonicalName: bestMatch.canonicalName,
    ...(brand ? { brand } : {}),
  };
}

/**
 * Parses a Brazilian Portuguese spoken grocery utterance into a structured ParsedVoiceItem
 * without requiring network access.
 */
export function parsePortugueseUtterance(
  transcript: string,
  existingProducts?: ExistingProductRef[]
): ParsedVoiceItem {
  const rawTranscript = transcript.trim();
  const normalizedInput = rawTranscript.replace(/\s+/g, " ");

  const { amount, mode, remaining: withoutPrice } = extractPrice(normalizedInput);
  const { quantity, unit, remaining: withoutQty } =
    extractQuantityAndUnit(withoutPrice);

  let unitPrice = 0;
  let totalPrice = 0;

  if (amount > 0) {
    if (mode === "unit") {
      unitPrice = round2(amount);
      totalPrice = round2(amount * quantity);
    } else {
      totalPrice = round2(amount);
      unitPrice = quantity > 0 ? round2(amount / quantity) : 0;
    }
  }

  const { normalizedUnitPrice, normalizedUnit } = computeNormalizedUnitPrice(
    quantity,
    unit,
    totalPrice
  );

  const name = formatDisplayName(withoutQty || normalizedInput);
  const matched = matchExistingProduct(name, existingProducts);

  return {
    name,
    canonicalKey: matched.canonicalKey,
    canonicalName: matched.canonicalName,
    ...(matched.brand ? { brand: matched.brand } : {}),
    quantity,
    unit,
    unitPrice,
    totalPrice,
    normalizedUnitPrice,
    normalizedUnit,
    rawTranscript,
    confidence: amount > 0 ? 0.85 : 0.7,
  };
}
