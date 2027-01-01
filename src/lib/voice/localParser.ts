import {
  computeNormalizedUnitPrice,
  slugifyCanonicalKey,
} from "@/lib/normalization";
import type { ExistingProductRef } from "@/lib/voice/schema";
import type { ParsedVoiceItem, UnitType } from "@/types/grocery";

const NUMBER_WORDS: Record<string, number> = {
  zero: 0,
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
  treze: 13,
  quatorze: 14,
  catorze: 14,
  quinze: 15,
  dezesseis: 16,
  dezessete: 17,
  dezoito: 18,
  dezenove: 19,
  vinte: 20,
  trinta: 30,
  quarenta: 40,
  cinquenta: 50,
  cincoenta: 50,
  sessenta: 60,
  setenta: 70,
  oitenta: 80,
  noventa: 90,
  cem: 100,
  cento: 100,
  duzentos: 200,
  trezentos: 300,
  quatrocentos: 400,
  quinhentos: 500,
};

const UNIT_WORD_VALUES: Record<string, number> = {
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
};

const TEEN_WORD_VALUES: Record<string, number> = {
  dez: 10,
  onze: 11,
  doze: 12,
  treze: 13,
  quatorze: 14,
  catorze: 14,
  quinze: 15,
  dezesseis: 16,
  dezessete: 17,
  dezoito: 18,
  dezenove: 19,
};

const TEN_WORD_VALUES: Record<string, number> = {
  vinte: 20,
  trinta: 30,
  quarenta: 40,
  cinquenta: 50,
  cincoenta: 50,
  sessenta: 60,
  setenta: 70,
  oitenta: 80,
  noventa: 90,
};

const HUNDRED_WORD_VALUES: Record<string, number> = {
  cento: 100,
  duzentos: 200,
  trezentos: 300,
  quatrocentos: 400,
  quinhentos: 500,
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
  lata: "un",
  latas: "un",
  caixa: "un",
  caixas: "un",
  caixinha: "un",
  caixinhas: "un",
  garrafa: "un",
  garrafas: "un",
  pote: "un",
  potes: "un",
  vidro: "un",
  vidros: "un",
  bandeja: "un",
  bandejas: "un",
  saco: "un",
  sacos: "un",
  fardo: "un",
  fardos: "un",
  frasco: "un",
  frascos: "un",
  barra: "un",
  barras: "un",
  rolo: "un",
  rolos: "un",
};

const PACKAGING_PREFIXES = [
  "lata",
  "latas",
  "latinha",
  "latinhas",
  "caixa",
  "caixas",
  "caixinha",
  "caixinhas",
  "pacote",
  "pacotes",
  "pacotinho",
  "garrafa",
  "garrafas",
  "pote",
  "potes",
  "vidro",
  "vidros",
  "bandeja",
  "bandejas",
  "saco",
  "sacos",
  "fardo",
  "fardos",
  "frasco",
  "frascos",
  "embalagem",
  "embalagens",
];

// Curated Brazilian supermarket brands (including common PT-BR Speech-to-Text phonetic variants)
const KNOWN_BRANDS: Array<{ aliases: string[]; display: string }> = [
  { aliases: ["italak", "italac"], display: "Italac" },
  { aliases: ["moca", "moça"], display: "Moça" },
  { aliases: ["piracanjuba"], display: "Piracanjuba" },
  { aliases: ["nestle", "nestlé"], display: "Nestlé" },
  { aliases: ["itambe", "itambé"], display: "Itambé" },
  { aliases: ["elege", "elegê"], display: "Elegê" },
  { aliases: ["parmalat"], display: "Parmalat" },
  { aliases: ["ninho"], display: "Ninho" },
  { aliases: ["tirol"], display: "Tirol" },
  { aliases: ["camil"], display: "Camil" },
  { aliases: ["tio joao", "tio joão"], display: "Tio João" },
  { aliases: ["kicaldo"], display: "Kicaldo" },
  { aliases: ["melitta", "melita"], display: "Melitta" },
  { aliases: ["pilao", "pilão"], display: "Pilão" },
  { aliases: ["3 coracoes", "tres coracoes", "três corações"], display: "3 Corações" },
  { aliases: ["sadia"], display: "Sadia" },
  { aliases: ["perdigao", "perdigão"], display: "Perdigão" },
  { aliases: ["seara"], display: "Seara" },
  { aliases: ["aurora"], display: "Aurora" },
  { aliases: ["friboi"], display: "Friboi" },
  { aliases: ["qualy", "quali"], display: "Qualy" },
  { aliases: ["vigor"], display: "Vigor" },
  { aliases: ["danone"], display: "Danone" },
  { aliases: ["activia"], display: "Activia" },
  { aliases: ["polenghi"], display: "Polenghi" },
  { aliases: ["catupiry"], display: "Catupiry" },
  { aliases: ["president", "président"], display: "Président" },
  { aliases: ["bauducco"], display: "Bauducco" },
  { aliases: ["barilla"], display: "Barilla" },
  { aliases: ["renata"], display: "Renata" },
  { aliases: ["adria"], display: "Adria" },
  { aliases: ["galo"], display: "Galo" },
  { aliases: ["gallo"], display: "Gallo" },
  { aliases: ["andorinha"], display: "Andorinha" },
  { aliases: ["dona benta"], display: "Dona Benta" },
  { aliases: ["uniao", "união"], display: "União" },
  { aliases: ["caravelas"], display: "Caravelas" },
  { aliases: ["soya"], display: "Soya" },
  { aliases: ["liza"], display: "Liza" },
  { aliases: ["heinz"], display: "Heinz" },
  { aliases: ["hellmanns", "hellmann's", "helmans"], display: "Hellmann's" },
  { aliases: ["quero"], display: "Quero" },
  { aliases: ["fugini"], display: "Fugini" },
  { aliases: ["yoki"], display: "Yoki" },
  { aliases: ["knorr"], display: "Knorr" },
  { aliases: ["maggi"], display: "Maggi" },
  { aliases: ["sazon", "sazón"], display: "Sazón" },
  { aliases: ["piraque", "piraquê"], display: "Piraquê" },
  { aliases: ["vitarella"], display: "Vitarella" },
  { aliases: ["panco"], display: "Panco" },
  { aliases: ["pullman"], display: "Pullman" },
  { aliases: ["wickbold"], display: "Wickbold" },
  { aliases: ["coca-cola", "coca cola"], display: "Coca-Cola" },
  { aliases: ["pepsi"], display: "Pepsi" },
  { aliases: ["antarctica", "antartica"], display: "Antarctica" },
  { aliases: ["nescau"], display: "Nescau" },
  { aliases: ["toddy"], display: "Toddy" },
  { aliases: ["lacta"], display: "Lacta" },
  { aliases: ["garoto"], display: "Garoto" },
  { aliases: ["kibon"], display: "Kibon" },
  { aliases: ["ype", "ypê", "ipe", "ipê"], display: "Ypê" },
  { aliases: ["omo"], display: "Omo" },
  { aliases: ["tixan"], display: "Tixan" },
  { aliases: ["brilhante"], display: "Brilhante" },
  { aliases: ["comfort"], display: "Comfort" },
  { aliases: ["downy"], display: "Downy" },
  { aliases: ["veja"], display: "Veja" },
  { aliases: ["qboa"], display: "Qboa" },
  { aliases: ["minuano"], display: "Minuano" },
  { aliases: ["limpol"], display: "Limpol" },
  { aliases: ["bombril"], display: "Bombril" },
  { aliases: ["dove"], display: "Dove" },
  { aliases: ["colgate"], display: "Colgate" },
  { aliases: ["neve"], display: "Neve" },
  { aliases: ["pampers"], display: "Pampers" },
  { aliases: ["huggies"], display: "Huggies" },
];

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
    normSuffix.includes("lata") ||
    normSuffix.includes("caixa") ||
    normSuffix.includes("garrafa") ||
    normSuffix.includes("pote") ||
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

const ALL_UNIT_WORDS =
  "kg|kilos?|quilos?|g|gr|gramas?|ml|mililitros?|l|lts?|litros?|pcts?|pacotes?|un|und|unid|unidades?|latas?|caixas?|caixinhas?|garrafas?|potes?|vidros?|bandejas?|sacos?|fardos?|frascos?|barras?|rolos?";

const PRICE_SUFFIX =
  "(?:\\s*(cada(?:\\s+(?:um(?:a)?|unidade|lata|caixa|caixinha|pacote|garrafa|pote|quilo|kilo|litro))?|a\\s+unidade|por\\s+(?:quilo|kilo|kg|litro|l|unidade|pacote|lata|caixa)|o\\s+(?:quilo|kilo|kg|litro|l)|no\\s+total|total|tudo))?";

const UNIT_LOOKAHEAD = `(?!\\s*(?:${ALL_UNIT_WORDS})${TOKEN_END})`;

const NON_PRICE_QUALIFIERS = new Set([
  "tipo",
  "numero",
  "nº",
  "tam",
  "tamanho",
  "classe",
  "grau",
  "fase",
  "etapa",
  "nota",
  "zero",
]);

const NUMERIC_BRAND_PATTERNS: Array<{ pattern: RegExp; original: string }> = [
  {
    pattern: new RegExp(
      `(${TOKEN_START})(?:3|tr[eê]s)\\s+cora[cç][oõ]es${TOKEN_END}`,
      "gi"
    ),
    original: "3 Corações",
  },
];

function protectNumericBrands(input: string): {
  masked: string;
  restore: (text: string) => string;
} {
  let masked = input;
  const replacements: Array<{ token: string; original: string }> = [];

  NUMERIC_BRAND_PATTERNS.forEach((entry, index) => {
    const token = `__BRAND_${index}__`;
    if (entry.pattern.test(masked)) {
      entry.pattern.lastIndex = 0;
      masked = masked.replace(
        entry.pattern,
        (_match, lead: string) => `${lead}${token}`
      );
      replacements.push({ token, original: entry.original });
    }
    entry.pattern.lastIndex = 0;
  });

  return {
    masked,
    restore: (text: string) => {
      let restored = text;
      for (const { token, original } of replacements) {
        restored = restored.replace(new RegExp(token, "g"), original);
      }
      return restored;
    },
  };
}

/**
 * Converts spoken PT-BR number words into digits for reliable price & quantity extraction
 * while preserving `"meio"`/`"meia"` (fractional half) and keeping `"<unit> e <ten>"`
 * (e.g., `"quatro e cinquenta"`) separated as `"4 e 50"` for reais-and-centavos parsing.
 */
function normalizeSpokenNumbers(input: string): string {
  let text = input;

  const hundredPat = Object.keys(HUNDRED_WORD_VALUES).join("|");
  const tenPat = Object.keys(TEN_WORD_VALUES).join("|");
  const teenPat = Object.keys(TEEN_WORD_VALUES).join("|");
  const unitPat = Object.keys(UNIT_WORD_VALUES).join("|");
  const simpleIntPat = [
    ...Object.keys(TEN_WORD_VALUES),
    ...Object.keys(TEEN_WORD_VALUES),
    ...Object.keys(UNIT_WORD_VALUES),
    "cem",
    "zero",
  ].join("|");

  // 1. Compound hundred + ten + unit (e.g. "cento e vinte e cinco" -> "125")
  text = text.replace(
    new RegExp(
      `(${TOKEN_START})(${hundredPat})\\s+e\\s+(${tenPat})\\s+e\\s+(${unitPat})${TOKEN_END}`,
      "gi"
    ),
    (_m, lead: string, h: string, t: string, u: string) => {
      const val =
        HUNDRED_WORD_VALUES[h.toLowerCase()] +
        TEN_WORD_VALUES[t.toLowerCase()] +
        UNIT_WORD_VALUES[u.toLowerCase()];
      return `${lead}${val}`;
    }
  );

  // 2. Compound hundred + (ten | teen | unit) (e.g. "duzentos e cinquenta" -> "250")
  text = text.replace(
    new RegExp(
      `(${TOKEN_START})(${hundredPat})\\s+e\\s+(${tenPat}|${teenPat}|${unitPat})${TOKEN_END}`,
      "gi"
    ),
    (_m, lead: string, h: string, rest: string) => {
      const rKey = rest.toLowerCase();
      const restVal =
        TEN_WORD_VALUES[rKey] ??
        TEEN_WORD_VALUES[rKey] ??
        UNIT_WORD_VALUES[rKey] ??
        0;
      return `${lead}${HUNDRED_WORD_VALUES[h.toLowerCase()] + restVal}`;
    }
  );

  // 3. Compound ten + unit (e.g. "vinte e dois" -> "22", "noventa e nove" -> "99")
  text = text.replace(
    new RegExp(
      `(${TOKEN_START})(${tenPat})\\s+e\\s+(${unitPat})${TOKEN_END}`,
      "gi"
    ),
    (_m, lead: string, t: string, u: string) => {
      const val =
        TEN_WORD_VALUES[t.toLowerCase()] + UNIT_WORD_VALUES[u.toLowerCase()];
      return `${lead}${val}`;
    }
  );

  // 4. Spoken currency pair "<word> [reais] e <word>" (e.g. "quatro e cinquenta" -> "4 e 50")
  text = text.replace(
    new RegExp(
      `(${TOKEN_START})(${simpleIntPat}|\\d+)(\\s+reais?)?\\s+e\\s+(${simpleIntPat}|\\d+)${TOKEN_END}`,
      "gi"
    ),
    (_m, lead: string, left: string, reaisPart: string | undefined, right: string) => {
      const leftVal = /^\d+$/.test(left) ? left : String(NUMBER_WORDS[left.toLowerCase()]);
      const rightVal = /^\d+$/.test(right) ? right : String(NUMBER_WORDS[right.toLowerCase()]);
      return `${lead}${leftVal}${reaisPart ?? ""} e ${rightVal}`;
    }
  );

  // 5. Standalone number word before currency/unit/price keywords
  text = text.replace(
    new RegExp(
      `(${TOKEN_START})(${simpleIntPat})(?=\\s+(?:reais?|centavos?|cada|${ALL_UNIT_WORDS})${TOKEN_END})`,
      "gi"
    ),
    (_m, lead: string, word: string) => {
      return `${lead}${NUMBER_WORDS[word.toLowerCase()]}`;
    }
  );

  // 6. Trailing standalone spoken integer at end of utterance (e.g. "banana sete" -> "banana 7")
  text = text.replace(
    new RegExp(`^(.+?)\\s+(${simpleIntPat})([\\s.!?]*)$`, "i"),
    (fullMatch, prefix: string, word: string, trailing: string) => {
      const lastWord = normalizeAsciiLower(
        prefix.trim().split(/\s+/).pop() ?? ""
      ).replace(/[^a-z0-9º]/g, "");
      if (!/[a-zA-ZÀ-ÿ]/.test(prefix) || NON_PRICE_QUALIFIERS.has(lastWord)) {
        return fullMatch;
      }
      return `${prefix} ${NUMBER_WORDS[word.toLowerCase()]}${trailing}`;
    }
  );

  return text;
}

function extractPrice(input: string): ExtractedPrice {
  // Pattern 1: "6 e 50", "4 e 50 cada unidade", "6 reais e 50 centavos", "por 6 e 50 cada"
  const spokenReaisCents = new RegExp(
    `(?:${TOKEN_START}(por|a|de)\\s+)?(?:r\\$\\s*)?(\\d+)\\s*(?:reais?\\s+)?e\\s+(\\d{1,2})(?:\\s*centavos?)?${PRICE_SUFFIX}${TOKEN_END}`,
    "i"
  );
  const m1 = spokenReaisCents.exec(input);
  if (m1 && m1.index !== undefined) {
    const reais = Number.parseInt(m1[2], 10);
    const centsRaw = m1[3];
    const hasCentavos = /centavos?/i.test(m1[0]);
    const cents =
      centsRaw.length === 1 && !hasCentavos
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
    `(?:${TOKEN_START}(por|a)\\s+)?(?:r\\$\\s*)?(\\d+[.,]\\d{1,2})(?!\\d)${UNIT_LOOKAHEAD}(?:\\s*reais?)?${PRICE_SUFFIX}${TOKEN_END}`,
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

  // Pattern 4: Integer preceded by "por"/"R$" or followed by "cada..."
  const cuedInteger = new RegExp(
    `(?:${TOKEN_START}(por|a)\\s+(?:r\\$\\s*)?(\\d+)${UNIT_LOOKAHEAD}${PRICE_SUFFIX}${TOKEN_END}|(?:r\\$\\s*)(\\d+)${UNIT_LOOKAHEAD}${PRICE_SUFFIX}${TOKEN_END}|${TOKEN_START}(\\d+)${UNIT_LOOKAHEAD}\\s+(cada(?:\\s+(?:um(?:a)?|unidade|lata|caixa|caixinha|pacote|garrafa|pote|quilo|kilo|litro))?|a\\s+unidade)${TOKEN_END})`,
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

  // Pattern 5: Trailing bare integer price (e.g. "banana 7", "arroz Camil 28")
  const trailingBareInteger = new RegExp(
    `^(.+?)\\s+(\\d+)${PRICE_SUFFIX}[\\s.!?]*$`,
    "i"
  );
  const m5 = trailingBareInteger.exec(input);
  if (m5) {
    const prefixText = m5[1].trim();
    const rawNum = m5[2];
    const suffix = m5[3];
    const lastWord = normalizeAsciiLower(
      prefixText.split(/\s+/).pop() ?? ""
    ).replace(/[^a-z0-9º]/g, "");
    const parsedInt = Number.parseInt(rawNum, 10);
    if (
      /[a-zA-ZÀ-ÿ]/.test(prefixText) &&
      parsedInt > 0 &&
      !NON_PRICE_QUALIFIERS.has(lastWord)
    ) {
      return {
        amount: round2(parsedInt),
        mode: classifyPriceMode(undefined, suffix),
        remaining: prefixText,
      };
    }
  }

  return { amount: 0, mode: "ambiguous", remaining: input };
}

function extractQuantityAndUnit(input: string): ExtractedQuantity {
  const numberPart =
    "(meio|meia|um|uma|dois|duas|três|tres|quatro|cinco|seis|sete|oito|nove|dez|onze|doze|\\d+(?:[.,]\\d+)?)";
  const unitPart = `(${ALL_UNIT_WORDS})`;

  // First look for explicit <quantity> <unit> (e.g., "5 quilos", "meio quilo de", "500g de", "3 unidades")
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

function stripPackagingPrefix(rawName: string): string {
  const pkgPat = PACKAGING_PREFIXES.join("|");
  const stripped = rawName.replace(
    new RegExp(`^(?:(?:uma?|a|o)\\s+)?(?:${pkgPat})\\s+de\\s+`, "i"),
    ""
  );
  return stripped.trim() || rawName.trim();
}

function extractExplicitOrKnownBrand(rawName: string): {
  cleanName: string;
  brand?: string;
} {
  // 1. Explicit "marca <Brand>" (e.g. "leite condensado marca Italac")
  const explicitBrandRegex = new RegExp(
    `${TOKEN_START}(?:da\\s+)?marca\\s+([A-Za-zÀ-ÿ0-9'\\-]+(?:\\s+[A-Za-zÀ-ÿ0-9'\\-]+)?)${TOKEN_END}`,
    "i"
  );
  const explicitMatch = explicitBrandRegex.exec(rawName);
  if (explicitMatch && explicitMatch.index !== undefined) {
    const candidateName = removeSpan(
      rawName,
      explicitMatch.index,
      explicitMatch.index + explicitMatch[0].length
    );
    if (candidateName.length >= 2) {
      const rawBrand = explicitMatch[1].trim();
      const normBrand = normalizeAsciiLower(rawBrand);
      const known = KNOWN_BRANDS.find((b) =>
        b.aliases.some((a) => normalizeAsciiLower(a) === normBrand)
      );
      return {
        cleanName: candidateName,
        brand: known ? known.display : formatDisplayName(rawBrand),
      };
    }
  }

  // 2. Known Brazilian supermarket brands (longest alias match first)
  const normInput = normalizeAsciiLower(rawName);
  for (const entry of KNOWN_BRANDS) {
    for (const alias of entry.aliases) {
      const normAlias = normalizeAsciiLower(alias).replace(
        /[.*+?^${}()|[\]\\]/g,
        "\\$&"
      );
      const regex = new RegExp(
        `${TOKEN_START}(?:da\\s+|do\\s+)?(${normAlias})${TOKEN_END}`,
        "i"
      );
      const match = regex.exec(normInput);
      if (match && match.index !== undefined) {
        // Compute equivalent slice on rawName using normalized-length alignment
        // Build word-based removal so accented chars never shift indices
        const aliasWords = normalizeAsciiLower(alias).split(/\s+/);
        const rawWords = rawName.split(/\s+/).filter(Boolean);
        let matchStart = -1;
        for (let i = 0; i <= rawWords.length - aliasWords.length; i++) {
          const sliceMatches = aliasWords.every(
            (aw, offset) =>
              normalizeAsciiLower(rawWords[i + offset]).replace(
                /^[,.;:!?()\-]+|[,.;:!?()\-]+$/g,
                ""
              ) === aw
          );
          if (sliceMatches) {
            matchStart = i;
            break;
          }
        }
        if (matchStart !== -1) {
          const remainingWords = [
            ...rawWords.slice(0, matchStart),
            ...rawWords.slice(matchStart + aliasWords.length),
          ];
          // Remove dangling "da"/"do" right before where the brand was
          if (
            matchStart > 0 &&
            remainingWords[matchStart - 1] &&
            /^(?:da|do)$/i.test(remainingWords[matchStart - 1])
          ) {
            remainingWords.splice(matchStart - 1, 1);
          }
          const candidateName = remainingWords.join(" ").trim();
          if (candidateName.length >= 2) {
            return {
              cleanName: candidateName,
              brand: entry.display,
            };
          }
        }
      }
    }
  }

  return { cleanName: rawName };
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
  const { masked, restore } = protectNumericBrands(
    rawTranscript.replace(/\s+/g, " ")
  );
  const normalizedInput = normalizeSpokenNumbers(masked);

  const { amount, mode, remaining: withoutPrice } =
    extractPrice(normalizedInput);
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

  const restoredRemaining = restore(withoutQty || normalizedInput);
  const withoutPackaging = stripPackagingPrefix(restoredRemaining);
  const { cleanName: nameWithoutBrand, brand: detectedBrand } =
    extractExplicitOrKnownBrand(withoutPackaging);
  const displayName = formatDisplayName(nameWithoutBrand);
  const matched = matchExistingProduct(displayName, existingProducts);
  const resolvedBrand = detectedBrand ?? matched.brand;

  return {
    name: matched.canonicalName || displayName,
    canonicalKey: matched.canonicalKey,
    canonicalName: matched.canonicalName,
    ...(resolvedBrand ? { brand: resolvedBrand } : {}),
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
