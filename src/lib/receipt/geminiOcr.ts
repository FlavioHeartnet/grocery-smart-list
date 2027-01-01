import { GoogleGenAI, Type } from "@google/genai";
import {
  geminiRawReceiptSchema,
  type GeminiRawReceipt,
} from "@/lib/receipt/schema";
import type { ExistingProductRef } from "@/lib/voice/schema";

export interface GeminiReceiptOcrInput {
  apiKey: string;
  image: {
    dataBase64: string;
    mimeType: string;
  };
  existingProducts?: ExistingProductRef[];
}

const DEFAULT_GEMINI_MODEL = "gemini-3.5-flash-lite";

function sanitizePromptField(value: string, maxLength: number): string {
  return value
    .replace(/[\r\n\t]+/g, " ")
    .trim()
    .slice(0, maxLength);
}

function buildSystemPrompt(existingProducts?: ExistingProductRef[]): string {
  const sanitizedProducts = (existingProducts ?? [])
    .slice(0, 100)
    .map((p) => ({
      canonicalKey: sanitizePromptField(p.canonicalKey, 120),
      canonicalName: sanitizePromptField(p.canonicalName, 120),
    }))
    .filter((p) => p.canonicalKey.length > 0 && p.canonicalName.length > 0);

  const catalogSection =
    sanitizedProducts.length > 0
      ? `\nProdutos já cadastrados na casa (quando um item da nota for claramente o mesmo produto base, prefira nomeá-lo de forma consistente com o catálogo abaixo):\n${sanitizedProducts
          .map((p) => `- ${p.canonicalKey}: ${p.canonicalName}`)
          .join("\n")}\n`
      : "";

  return [
    "Você é um especialista em leitura (OCR) e estruturação de notas fiscais e cupons fiscais de supermercados brasileiros (NFC-e / SAT / cupom fiscal) em português do Brasil (pt-BR).",
    "Analise a imagem enviada e extraia todos os itens comprados, o nome do supermercado, a data da compra e o valor total pago.",
    "Regras:",
    "- Extraia supermarketName com o nome fantasia ou razão social limpa do supermercado, se visível.",
    "- Extraia date no formato ISO YYYY-MM-DD (ex: '2026-05-14'), se visível na nota.",
    "- Extraia receiptTotal com o valor final efetivamente pago (Valor a Pagar / Total Líquido após descontos). Se não estiver visível, retorne 0.",
    "- Para cada item da nota, expanda abreviações típicas de cupom fiscal brasileiro para nomes limpos e naturais em pt-BR, removendo códigos de barras, pesos redundantes ou códigos internos (ex: 'LEITE COND MOCA 395G' -> name: 'Leite Condensado', brand: 'Moça'; 'CR LEITE PIRAC 200G' -> name: 'Creme de Leite', brand: 'Piracanjuba'; 'ARR T1 CAMIL 5KG' -> name: 'Arroz Tipo 1', brand: 'Camil').",
    "- Separe a marca em brand sempre que ela estiver clara na linha; caso contrário, retorne brand: null.",
    "- Infira unit usando apenas os valores permitidos: 'un', 'kg', 'g', 'l', 'ml', 'pct'. Em itens vendidos por peso na balança (ex: '0,450 KG x 49,90'), use quantity: 0.45, unit: 'kg', unitPrice: 49.9, totalPrice: 22.46.",
    "- Em totalPrice, use o valor líquido do item (já descontando eventual desconto de item mostrado logo abaixo da linha).",
    "- Preserve o texto original da linha da nota em rawLine quando legível.",
    "- Não inclua linhas de subtotal, troco, forma de pagamento, tributos ou descontos globais como itens em items.",
    "- Se a imagem estiver ilegível, desfocada demais ou não for uma nota/cupom fiscal, NÃO invente itens: retorne items: [], receiptTotal: 0 e notes: 'Não foi possível ler os itens da nota fiscal.'.",
    catalogSection,
  ].join("\n");
}

/**
 * Calls Gemini on the server to extract structured receipt data
 * from a Brazilian supermarket receipt (NFC-e / cupom fiscal) image.
 */
export async function extractReceiptWithGemini(
  input: GeminiReceiptOcrInput
): Promise<GeminiRawReceipt> {
  const ai = new GoogleGenAI({ apiKey: input.apiKey });
  const model = process.env.GEMINI_MODEL?.trim() || DEFAULT_GEMINI_MODEL;

  const response = await ai.models.generateContent({
    model,
    contents: [
      {
        role: "user",
        parts: [
          {
            inlineData: {
              mimeType: input.image.mimeType,
              data: input.image.dataBase64,
            },
          },
          {
            text: "Leia esta nota fiscal de supermercado brasileiro e retorne todos os itens, o supermercado, a data e o valor total pago no formato JSON especificado.",
          },
        ],
      },
    ],
    config: {
      systemInstruction: buildSystemPrompt(input.existingProducts),
      responseMimeType: "application/json",
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          supermarketName: { type: Type.STRING, nullable: true },
          date: { type: Type.STRING, nullable: true },
          items: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                name: { type: Type.STRING, nullable: true },
                brand: { type: Type.STRING, nullable: true },
                quantity: { type: Type.NUMBER, nullable: true },
                unit: {
                  type: Type.STRING,
                  enum: ["un", "kg", "g", "l", "ml", "pct"],
                  nullable: true,
                },
                unitPrice: { type: Type.NUMBER, nullable: true },
                totalPrice: { type: Type.NUMBER, nullable: true },
                rawLine: { type: Type.STRING, nullable: true },
              },
            },
          },
          receiptTotal: { type: Type.NUMBER, nullable: true },
          confidence: { type: Type.NUMBER, nullable: true },
          notes: { type: Type.STRING, nullable: true },
        },
      },
    },
  });

  const text = response.text;
  if (!text) {
    throw new Error("Resposta vazia do modelo Gemini.");
  }

  const parsedJson: unknown = JSON.parse(text);
  return geminiRawReceiptSchema.parse(parsedJson);
}
