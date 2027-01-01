import { z } from "zod";
import { unitTypeSchema } from "@/lib/voice/schema";

const optionalTrimmedString = (maxLength: number) =>
  z
    .string()
    .max(maxLength)
    .nullable()
    .optional()
    .transform((value) => {
      const trimmed = value?.trim();
      return trimmed ? trimmed : undefined;
    });

export const receiptLineItemSchema = z.object({
  name: z.string().trim().min(1).max(200),
  brand: optionalTrimmedString(120),
  quantity: z.number().finite().positive().max(100_000).default(1),
  unit: unitTypeSchema.default("un"),
  unitPrice: z.number().finite().nonnegative().max(1_000_000).default(0),
  totalPrice: z.number().finite().nonnegative().max(10_000_000).default(0),
  rawLine: z.string().max(300).nullable().optional(),
});

export type ReceiptLineItem = z.infer<typeof receiptLineItemSchema>;

export const receiptOcrResultSchema = z.object({
  supermarketName: z.string().max(120).nullable().optional(),
  date: z.string().max(40).nullable().optional(),
  items: z.array(receiptLineItemSchema),
  receiptTotal: z.number().finite().nonnegative().max(10_000_000),
  confidence: z.number().finite().min(0).max(1).nullable().optional(),
  notes: z.string().max(500).nullable().optional(),
});

export type ReceiptOcrResult = z.infer<typeof receiptOcrResultSchema>;

export const receiptOcrResponseSchema = z.object({
  receipt: receiptOcrResultSchema,
  source: z.literal("gemini"),
});

export type ReceiptOcrResponse = z.infer<typeof receiptOcrResponseSchema>;

export const geminiRawReceiptLineItemSchema = z.object({
  name: z.string().nullable().optional(),
  brand: z.string().nullable().optional(),
  quantity: z.number().finite().nonnegative().nullable().optional(),
  unit: unitTypeSchema.nullable().optional(),
  unitPrice: z.number().finite().nonnegative().nullable().optional(),
  totalPrice: z.number().finite().nonnegative().nullable().optional(),
  rawLine: z.string().nullable().optional(),
});

export type GeminiRawReceiptLineItem = z.infer<
  typeof geminiRawReceiptLineItemSchema
>;

export const geminiRawReceiptSchema = z.object({
  supermarketName: z.string().nullable().optional(),
  date: z.string().nullable().optional(),
  items: z.array(geminiRawReceiptLineItemSchema).nullable().optional(),
  receiptTotal: z.number().finite().nonnegative().nullable().optional(),
  confidence: z.number().finite().min(0).max(1).nullable().optional(),
  notes: z.string().nullable().optional(),
});

export type GeminiRawReceipt = z.infer<typeof geminiRawReceiptSchema>;
