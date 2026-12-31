import { GoogleGenAI, Type } from "@google/genai";
import {
  geminiRawExtractionSchema,
  type ExistingProductRef,
  type GeminiRawExtraction,
} from "@/lib/voice/schema";

export interface GeminiExtractInput {
  apiKey: string;
  transcript?: string;
  audio?: {
    dataBase64: string;
    mimeType: string;
  };
  existingProducts?: ExistingProductRef[];
}

const DEFAULT_GEMINI_MODEL = "gemini-3.5-flash-lite";

function buildSystemPrompt(existingProducts?: ExistingProductRef[]): string {
  const catalogSection =
    existingProducts && existingProducts.length > 0
      ? `\nProdutos já cadastrados na casa (prefira reutilizar canonicalKey e canonicalName quando for o mesmo produto base, ignorando marca/plural):\n${existingProducts
          .slice(0, 100)
          .map((p) => `- ${p.canonicalKey}: ${p.canonicalName}`)
          .join("\n")}\n`
      : "";

  return [
    "Você é um extrator estruturado de itens de supermercado em português do Brasil (pt-BR).",
    "Extraia exatamente UM item da fala ou transcrição do usuário.",
    "Regras:",
    "- Converta números por extenso (ex: 'três unidades' -> quantity: 3, unit: 'un'; 'quatro e cinquenta cada unidade' -> unitPrice: 4.5; 'meio quilo' -> quantity: 0.5, unit: 'kg').",
    "- Unidades permitidas em unit: 'un', 'kg', 'g', 'l', 'ml', 'pct'.",
    "- Se o usuário disser 'cada', 'cada unidade', 'a unidade', 'o quilo' ou 'o litro', o preço falado é unitPrice e totalPrice = unitPrice * quantity.",
    "- Se o usuário disser 'por X reais' ou der o valor de um pacote/peso (ex: 'arroz 5 quilos 28 reais'), o valor falado é totalPrice e unitPrice = totalPrice / quantity.",
    "- Se nenhum preço for mencionado, retorne unitPrice: 0 e totalPrice: 0.",
    "- Remova palavras de embalagem ('lata de', 'caixa de', 'garrafa de'), quantidade e preço de name e canonicalName.",
    "- name e canonicalName devem trazer o nome limpo do produto no singular sem a marca (ex: 'Leite Condensado'); brand deve conter a marca corrigida se falada (ex: 'Italak' -> 'Italac', 'Moça').",
    "- Exemplo: 'lata de leite condensado Italak três unidades quatro e cinquenta cada unidade' -> name: 'Leite Condensado', canonicalName: 'Leite Condensado', canonicalKey: 'leite-condensado', brand: 'Italac', quantity: 3, unit: 'un', unitPrice: 4.5, totalPrice: 13.5.",
    "- Inclua a transcrição fiel em rawTranscript.",
    "- Se o áudio contiver apenas ruído de fundo, silêncio, anúncios do mercado ou conversa sem mencionar nenhum produto de supermercado, NÃO invente um item: retorne apenas { \"noItem\": true }.",
    catalogSection,
  ].join("\n");
}

/**
 * Calls Gemini on the server to extract structured grocery item fields
 * from an audio recording and/or PT-BR transcript.
 */
export async function extractItemWithGemini(
  input: GeminiExtractInput
): Promise<GeminiRawExtraction> {
  const ai = new GoogleGenAI({ apiKey: input.apiKey });

  const parts: Array<
    | { text: string }
    | { inlineData: { mimeType: string; data: string } }
  > = [];

  if (input.audio) {
    parts.push({
      inlineData: {
        mimeType: input.audio.mimeType || "audio/webm",
        data: input.audio.dataBase64,
      },
    });
  }

  if (input.transcript) {
    parts.push({
      text: `Transcrição do usuário: "${input.transcript}"`,
    });
  } else {
    parts.push({
      text: "Transcreva o áudio em pt-BR e extraia o item de supermercado no formato JSON especificado. Se não houver produto mencionado (apenas ruído, silêncio ou conversa aleatória), retorne { \"noItem\": true }.",
    });
  }

  const model = process.env.GEMINI_MODEL?.trim() || DEFAULT_GEMINI_MODEL;

  const response = await ai.models.generateContent({
    model,
    contents: [{ role: "user", parts }],
    config: {
      systemInstruction: buildSystemPrompt(input.existingProducts),
      responseMimeType: "application/json",
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          noItem: { type: Type.BOOLEAN },
          name: { type: Type.STRING, nullable: true },
          canonicalName: { type: Type.STRING, nullable: true },
          canonicalKey: { type: Type.STRING, nullable: true },
          brand: { type: Type.STRING, nullable: true },
          quantity: { type: Type.NUMBER },
          unit: {
            type: Type.STRING,
            enum: ["un", "kg", "g", "l", "ml", "pct"],
          },
          unitPrice: { type: Type.NUMBER },
          totalPrice: { type: Type.NUMBER },
          rawTranscript: { type: Type.STRING, nullable: true },
          confidence: { type: Type.NUMBER, nullable: true },
        },
      },
    },
  });

  const text = response.text;
  if (!text) {
    throw new Error("Resposta vazia do modelo Gemini.");
  }

  const parsedJson: unknown = JSON.parse(text);
  return geminiRawExtractionSchema.parse(parsedJson);
}
