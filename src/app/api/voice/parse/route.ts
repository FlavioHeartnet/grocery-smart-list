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
  const quantity = raw.quantity > 0 ? raw.quantity : 1;
  const unit = raw.unit;

  let totalPrice = round2(raw.totalPrice);
  let unitPrice = round2(raw.unitPrice);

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

  const baseName = raw.canonicalName?.trim() || raw.name.trim();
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
    name: raw.name.trim(),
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
    return result.success ? result.data : [];
  } catch {
    return [];
  }
}

export async function POST(req: Request): Promise<Response> {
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
        const buffer = Buffer.from(await audioEntry.arrayBuffer());
        const normalizedMimeType =
          (audioEntry.type || "audio/webm").split(";")[0]?.trim() ||
          "audio/webm";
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
        existingProducts = validated.data.existingProducts ?? [];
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
