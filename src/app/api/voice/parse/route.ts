import { NextResponse } from "next/server";
import { z } from "zod";
import {
  computeNormalizedUnitPrice,
  slugifyCanonicalKey,
} from "@/lib/normalization";
import { extractItemWithGemini } from "@/lib/voice/geminiParser";
import {
  matchExistingProduct,
  parsePortugueseUtterance,
} from "@/lib/voice/localParser";
import {
  existingProductRefSchema,
  parsedVoiceItemSchema,
  type ExistingProductRef,
  type GeminiRawExtraction,
} from "@/lib/voice/schema";
import type { ParsedVoiceItem } from "@/types/grocery";

export const runtime = "nodejs";

const MAX_AUDIO_BYTES = 4 * 1024 * 1024; // 4 MB
const MAX_TRANSCRIPT_LENGTH = 500;
const HARD_MAX_TRANSCRIPT_LENGTH = 1000;
const MAX_EXISTING_PRODUCTS = 200;

const ALLOWED_AUDIO_MIMES = new Set([
  "audio/webm",
  "audio/mp4",
  "audio/mpeg",
  "audio/ogg",
  "audio/wav",
  "audio/aac",
  "audio/x-m4a",
  "application/octet-stream",
]);

const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX_REQUESTS = 60;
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

const jsonBodySchema = z.object({
  transcript: z.string().optional(),
  existingProducts: z.array(existingProductRefSchema).optional(),
});

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function finalizeGeminiItem(
  raw: GeminiRawExtraction,
  fallbackTranscript: string | undefined,
  existingProducts?: ExistingProductRef[]
): ParsedVoiceItem {
  const cleanName = raw.name?.trim() || "";
  const quantity =
    raw.quantity !== undefined && raw.quantity > 0 ? raw.quantity : 1;
  const unit = raw.unit ?? "un";

  let totalPrice = round2(raw.totalPrice ?? 0);
  let unitPrice = round2(raw.unitPrice ?? 0);

  if (totalPrice <= 0 && unitPrice > 0) {
    totalPrice = round2(unitPrice * quantity);
  } else if (unitPrice <= 0 && totalPrice > 0) {
    unitPrice = round2(totalPrice / quantity);
  }

  const { normalizedUnitPrice, normalizedUnit } = computeNormalizedUnitPrice(
    quantity,
    unit,
    totalPrice
  );

  const baseName = raw.canonicalName?.trim() || cleanName;
  const matched = matchExistingProduct(baseName, existingProducts);

  const canonicalKey =
    raw.canonicalKey &&
    existingProducts?.some((p) => p.canonicalKey === raw.canonicalKey)
      ? raw.canonicalKey
      : matched.canonicalKey || slugifyCanonicalKey(baseName) || "item";

  const canonicalName =
    existingProducts?.find((p) => p.canonicalKey === canonicalKey)
      ?.canonicalName ||
    matched.canonicalName ||
    baseName;

  const brand = raw.brand?.trim() || matched.brand;

  return parsedVoiceItemSchema.parse({
    name: cleanName,
    canonicalKey,
    canonicalName,
    ...(brand ? { brand } : {}),
    quantity,
    unit,
    unitPrice,
    totalPrice,
    normalizedUnitPrice,
    normalizedUnit,
    rawTranscript: raw.rawTranscript?.trim() || fallbackTranscript,
    confidence: raw.confidence ?? 0.9,
  });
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

export async function POST(req: Request): Promise<Response> {
  const clientIp = getClientIp(req);
  if (!checkRateLimit(clientIp)) {
    return NextResponse.json(
      {
        error:
          "Muitas requisições de voz em sequência. Aguarde alguns segundos e tente novamente.",
      },
      { status: 429 }
    );
  }

  const contentType = req.headers.get("content-type") ?? "";
  let transcript: string | undefined;
  let existingProducts: ExistingProductRef[] = [];
  let audioData: { dataBase64: string; mimeType: string } | undefined;

  try {
    if (contentType.includes("multipart/form-data")) {
      const formData = await req.formData();
      const audioEntry = formData.get("audio");
      const transcriptEntry = formData.get("transcript");
      const existingEntry = formData.get("existingProducts");

      if (typeof transcriptEntry === "string" && transcriptEntry.trim()) {
        transcript = transcriptEntry.trim();
      }

      if (typeof existingEntry === "string") {
        existingProducts = parseExistingProductsField(existingEntry);
      }

      if (audioEntry instanceof Blob && audioEntry.size > 0) {
        if (audioEntry.size > MAX_AUDIO_BYTES) {
          return NextResponse.json(
            {
              error:
                "Arquivo de áudio muito grande (limite de 4 MB). Grave um trecho mais curto.",
            },
            { status: 413 }
          );
        }

        const normalizedMimeType =
          (audioEntry.type || "audio/webm").split(";")[0]?.trim().toLowerCase() ||
          "audio/webm";

        if (!ALLOWED_AUDIO_MIMES.has(normalizedMimeType)) {
          return NextResponse.json(
            {
              error:
                "Formato de áudio não suportado. Envie um áudio em WebM, MP4, OGG, WAV, MP3 ou AAC.",
            },
            { status: 415 }
          );
        }

        const buffer = Buffer.from(await audioEntry.arrayBuffer());
        if (buffer.byteLength > MAX_AUDIO_BYTES) {
          return NextResponse.json(
            {
              error:
                "Arquivo de áudio muito grande (limite de 4 MB). Grave um trecho mais curto.",
            },
            { status: 413 }
          );
        }

        audioData = {
          dataBase64: buffer.toString("base64"),
          mimeType: normalizedMimeType,
        };
      }
    } else {
      const bodyText = await req.text();
      if (bodyText.trim()) {
        const parsedJson: unknown = JSON.parse(bodyText);
        const validated = jsonBodySchema.safeParse(parsedJson);
        if (!validated.success) {
          return NextResponse.json(
            {
              error:
                "Formato de requisição inválido. Envie um texto em 'transcript' ou um arquivo de áudio.",
            },
            { status: 400 }
          );
        }
        transcript = validated.data.transcript?.trim() || undefined;
        existingProducts = (validated.data.existingProducts ?? []).slice(
          0,
          MAX_EXISTING_PRODUCTS
        );
      }
    }
  } catch {
    return NextResponse.json(
      {
        error:
          "Não foi possível ler os dados enviados. Verifique o JSON ou o arquivo de áudio.",
      },
      { status: 400 }
    );
  }

  if (transcript) {
    if (transcript.length > HARD_MAX_TRANSCRIPT_LENGTH) {
      return NextResponse.json(
        {
          error:
            "A transcrição enviada é muito longa (máximo de 1000 caracteres).",
        },
        { status: 400 }
      );
    }
    if (transcript.length > MAX_TRANSCRIPT_LENGTH) {
      transcript = transcript.slice(0, MAX_TRANSCRIPT_LENGTH);
    }
  }

  if (!audioData && !transcript) {
    return NextResponse.json(
      {
        error:
          "Nenhum áudio ou transcrição informado. Fale o item ou digite a descrição para continuar.",
      },
      { status: 400 }
    );
  }

  const apiKey = process.env.GEMINI_API_KEY?.trim();

  if (!apiKey) {
    if (transcript) {
      const item = parsePortugueseUtterance(transcript, existingProducts);
      return NextResponse.json({ item, source: "local" }, { status: 200 });
    }

    return NextResponse.json(
      {
        error:
          "Chave GEMINI_API_KEY não configurada no servidor. Configure a variável de ambiente ou envie a transcrição por texto.",
      },
      { status: 503 }
    );
  }

  try {
    const rawExtraction = await extractItemWithGemini({
      apiKey,
      transcript,
      audio: audioData,
      existingProducts,
    });

    if (rawExtraction.noItem === true || !rawExtraction.name?.trim()) {
      return NextResponse.json(
        { item: null, noItem: true, source: "gemini" },
        { status: 200 }
      );
    }

    const item = finalizeGeminiItem(rawExtraction, transcript, existingProducts);
    return NextResponse.json({ item, source: "gemini" }, { status: 200 });
  } catch (err) {
    console.error(
      "[voice/parse] Gemini extraction failed, falling back:",
      err instanceof Error ? err.message : String(err)
    );
    if (transcript) {
      const item = parsePortugueseUtterance(transcript, existingProducts);
      return NextResponse.json({ item, source: "local" }, { status: 200 });
    }

    return NextResponse.json(
      {
        error:
          "Não foi possível processar o áudio com o Gemini no momento. Tente novamente ou informe o item manualmente.",
      },
      { status: 502 }
    );
  }
}
