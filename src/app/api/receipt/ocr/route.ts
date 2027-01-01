import { NextResponse } from "next/server";
import { z } from "zod";
import { extractReceiptWithGemini } from "@/lib/receipt/geminiOcr";
import {
  receiptOcrResultSchema,
  type GeminiRawReceipt,
  type GeminiRawReceiptLineItem,
  type ReceiptLineItem,
  type ReceiptOcrResult,
} from "@/lib/receipt/schema";
import {
  existingProductRefSchema,
  type ExistingProductRef,
} from "@/lib/voice/schema";

export const runtime = "nodejs";
export const maxDuration = 60;

const MAX_IMAGE_BYTES = 4 * 1024 * 1024; // 4 MB
const MAX_EXISTING_PRODUCTS = 200;
const MAX_OCR_QUANTITY = 100_000;
const MAX_OCR_UNIT_PRICE = 1_000_000;
const MAX_OCR_TOTAL_PRICE = 10_000_000;

const ALLOWED_IMAGE_MIMES = new Set([
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
  "image/heic",
  "image/heif",
]);

const HEIC_FTYP_BRANDS = new Set([
  "heic",
  "heix",
  "hevc",
  "hevx",
  "mif1",
  "msf1",
  "heim",
  "heis",
]);

function detectImageMimeFromBytes(bytes: Uint8Array): string | null {
  if (
    bytes.length >= 3 &&
    bytes[0] === 0xff &&
    bytes[1] === 0xd8 &&
    bytes[2] === 0xff
  ) {
    return "image/jpeg";
  }

  if (
    bytes.length >= 4 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47
  ) {
    return "image/png";
  }

  if (bytes.length >= 12) {
    const header = String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]);
    const webpTag = String.fromCharCode(
      bytes[8],
      bytes[9],
      bytes[10],
      bytes[11]
    );
    if (header === "RIFF" && webpTag === "WEBP") {
      return "image/webp";
    }

    const ftyp = String.fromCharCode(bytes[4], bytes[5], bytes[6], bytes[7]);
    if (ftyp === "ftyp" && HEIC_FTYP_BRANDS.has(webpTag)) {
      return "image/heic";
    }
  }

  return null;
}

const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX_REQUESTS = 20;
const rateLimitBuckets = new Map<string, number[]>();

function getClientIp(req: Request): string {
  const forwarded = req.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }
  const realIp = req.headers.get("x-real-ip")?.trim();
  if (realIp) return realIp;
  return "unknown";
}

function checkRateLimit(ip: string): boolean {
  const now = Date.now();
  const windowStart = now - RATE_LIMIT_WINDOW_MS;

  if (rateLimitBuckets.size > 1000) {
    for (const [key, stamps] of rateLimitBuckets.entries()) {
      const recent = stamps.filter((ts) => ts > windowStart);
      if (recent.length === 0) {
        rateLimitBuckets.delete(key);
      } else {
        rateLimitBuckets.set(key, recent);
      }
    }
  }

  const existing = rateLimitBuckets.get(ip) ?? [];
  const recent = existing.filter((ts) => ts > windowStart);
  if (recent.length >= RATE_LIMIT_MAX_REQUESTS) {
    rateLimitBuckets.set(ip, recent);
    return false;
  }
  recent.push(now);
  rateLimitBuckets.set(ip, recent);
  return true;
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function clampNonNegative(value: number, max: number): number {
  if (!Number.isFinite(value) || value < 0) return 0;
  return Math.min(max, value);
}

function clampOptionalString(
  value: string | null | undefined,
  maxLength: number
): string | undefined {
  if (!value) return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  return trimmed.slice(0, maxLength);
}

function parseExistingProductsField(raw: unknown): ExistingProductRef[] {
  if (!raw) {
    return [];
  }
  try {
    const parsed = typeof raw === "string" ? JSON.parse(raw) : raw;
    const result = z.array(existingProductRefSchema).safeParse(parsed);
    return result.success ? result.data.slice(0, MAX_EXISTING_PRODUCTS) : [];
  } catch {
    return [];
  }
}

function normalizeLineItem(
  raw: GeminiRawReceiptLineItem
): ReceiptLineItem | null {
  const name = clampOptionalString(raw.name, 200);
  if (!name) {
    return null;
  }

  const quantity =
    raw.quantity !== undefined &&
    raw.quantity !== null &&
    raw.quantity > 0 &&
    raw.quantity <= MAX_OCR_QUANTITY
      ? raw.quantity
      : 1;
  const unit = raw.unit ?? "un";

  let unitPrice = clampNonNegative(round2(raw.unitPrice ?? 0), MAX_OCR_UNIT_PRICE);
  let totalPrice = clampNonNegative(
    round2(raw.totalPrice ?? 0),
    MAX_OCR_TOTAL_PRICE
  );

  if (totalPrice <= 0 && unitPrice > 0) {
    totalPrice = clampNonNegative(
      round2(unitPrice * quantity),
      MAX_OCR_TOTAL_PRICE
    );
  } else if (unitPrice <= 0 && totalPrice > 0) {
    unitPrice = clampNonNegative(
      round2(totalPrice / quantity),
      MAX_OCR_UNIT_PRICE
    );
  }

  const brand = clampOptionalString(raw.brand, 120);
  const rawLine = clampOptionalString(raw.rawLine, 300);

  return {
    name,
    ...(brand ? { brand } : {}),
    quantity,
    unit,
    unitPrice,
    totalPrice,
    ...(rawLine ? { rawLine } : {}),
  };
}

function finalizeReceipt(raw: GeminiRawReceipt): ReceiptOcrResult {
  const items = (raw.items ?? [])
    .map(normalizeLineItem)
    .filter((item): item is ReceiptLineItem => item !== null);

  let receiptTotal = clampNonNegative(
    round2(raw.receiptTotal ?? 0),
    MAX_OCR_TOTAL_PRICE
  );
  if (receiptTotal <= 0 && items.length > 0) {
    receiptTotal = clampNonNegative(
      round2(items.reduce((sum, item) => sum + item.totalPrice, 0)),
      MAX_OCR_TOTAL_PRICE
    );
  }

  const supermarketName = clampOptionalString(raw.supermarketName, 120);
  const date = clampOptionalString(raw.date, 40);
  const notes = clampOptionalString(raw.notes, 500);
  const confidence =
    raw.confidence !== undefined && raw.confidence !== null
      ? Math.min(1, Math.max(0, raw.confidence))
      : undefined;

  return receiptOcrResultSchema.parse({
    ...(supermarketName ? { supermarketName } : {}),
    ...(date ? { date } : {}),
    items,
    receiptTotal,
    ...(confidence !== undefined ? { confidence } : {}),
    ...(notes ? { notes } : {}),
  });
}

export async function POST(req: Request): Promise<Response> {
  const clientIp = getClientIp(req);
  if (!checkRateLimit(clientIp)) {
    return NextResponse.json(
      {
        error:
          "Muitas leituras de nota fiscal em sequência. Aguarde alguns segundos e tente novamente.",
      },
      { status: 429 }
    );
  }

  const contentType = req.headers.get("content-type") ?? "";
  if (!contentType.includes("multipart/form-data")) {
    return NextResponse.json(
      {
        error:
          "Envie a imagem da nota fiscal usando multipart/form-data no campo 'image'.",
      },
      { status: 400 }
    );
  }

  let existingProducts: ExistingProductRef[] = [];
  let imageData: { dataBase64: string; mimeType: string } | undefined;

  try {
    const formData = await req.formData();
    const imageEntry = formData.get("image");
    const existingEntry = formData.get("existingProducts");

    if (typeof existingEntry === "string") {
      existingProducts = parseExistingProductsField(existingEntry);
    }

    if (!(imageEntry instanceof Blob) || imageEntry.size === 0) {
      return NextResponse.json(
        {
          error:
            "Nenhuma imagem enviada. Selecione ou fotografe a nota fiscal para continuar.",
        },
        { status: 400 }
      );
    }

    if (imageEntry.size > MAX_IMAGE_BYTES) {
      return NextResponse.json(
        {
          error:
            "Imagem muito grande (limite de 4 MB). Tente enviar uma foto com menor resolução.",
        },
        { status: 413 }
      );
    }

    const normalizedMimeType =
      (imageEntry.type || "").split(";")[0]?.trim().toLowerCase() ?? "";
    const isEmptyOrOctetStream =
      normalizedMimeType === "" ||
      normalizedMimeType === "application/octet-stream";

    if (!isEmptyOrOctetStream && !ALLOWED_IMAGE_MIMES.has(normalizedMimeType)) {
      return NextResponse.json(
        {
          error:
            "Formato de imagem não suportado. Envie uma foto em JPEG, PNG, WebP ou HEIC.",
        },
        { status: 415 }
      );
    }

    const buffer = Buffer.from(await imageEntry.arrayBuffer());
    if (buffer.byteLength > MAX_IMAGE_BYTES) {
      return NextResponse.json(
        {
          error:
            "Imagem muito grande (limite de 4 MB). Tente enviar uma foto com menor resolução.",
        },
        { status: 413 }
      );
    }

    const detectedMime = detectImageMimeFromBytes(buffer);
    let geminiMimeType: string;

    if (isEmptyOrOctetStream) {
      if (!detectedMime) {
        return NextResponse.json(
          {
            error:
              "Formato de imagem não suportado. Envie uma foto em JPEG, PNG, WebP ou HEIC.",
          },
          { status: 415 }
        );
      }
      geminiMimeType = detectedMime;
    } else {
      if (buffer.length >= 12 && !detectedMime) {
        return NextResponse.json(
          {
            error:
              "Formato de imagem não suportado. Envie uma foto em JPEG, PNG, WebP ou HEIC.",
          },
          { status: 415 }
        );
      }
      geminiMimeType =
        detectedMime ??
        (normalizedMimeType === "image/jpg"
          ? "image/jpeg"
          : normalizedMimeType);
    }

    imageData = {
      dataBase64: buffer.toString("base64"),
      mimeType: geminiMimeType,
    };
  } catch {
    return NextResponse.json(
      {
        error:
          "Não foi possível ler a imagem enviada. Verifique o arquivo e tente novamente.",
      },
      { status: 400 }
    );
  }

  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    return NextResponse.json(
      {
        error:
          "Chave GEMINI_API_KEY não configurada no servidor. Configure a variável de ambiente para usar a leitura de notas fiscais.",
      },
      { status: 503 }
    );
  }

  try {
    const rawReceipt = await extractReceiptWithGemini({
      apiKey,
      image: imageData,
      existingProducts,
    });

    const receipt = finalizeReceipt(rawReceipt);
    return NextResponse.json({ receipt, source: "gemini" }, { status: 200 });
  } catch (err) {
    console.error(
      "[receipt/ocr] Gemini OCR failed:",
      err instanceof Error ? err.message : String(err)
    );
    return NextResponse.json(
      {
        error:
          "Não foi possível ler a nota fiscal com o Gemini no momento. Tente novamente ou adicione os itens manualmente.",
      },
      { status: 502 }
    );
  }
}
