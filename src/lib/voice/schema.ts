import { z } from "zod";
import type {
  NormalizedUnit,
  ParsedVoiceItem,
  UnitType,
} from "@/types/grocery";

export const unitTypeSchema: z.ZodType<UnitType> = z.enum([
  "un",
  "kg",
  "g",
  "l",
  "ml",
  "pct",
]);

export const normalizedUnitSchema: z.ZodType<NormalizedUnit> = z.enum([
  "un",
  "kg",
  "l",
]);

export const existingProductRefSchema = z.object({
  canonicalKey: z.string().min(1).max(120),
  canonicalName: z.string().min(1).max(200),
});

export type ExistingProductRef = z.infer<typeof existingProductRefSchema>;

export const parsedVoiceItemSchema: z.ZodType<ParsedVoiceItem> = z.object({
  name: z.string().min(1),
  canonicalKey: z.string().min(1),
  canonicalName: z.string().min(1),
  brand: z.string().min(1).optional(),
  quantity: z.number().finite().positive(),
  unit: unitTypeSchema,
  unitPrice: z.number().finite().nonnegative(),
  totalPrice: z.number().finite().nonnegative(),
  normalizedUnitPrice: z.number().finite().nonnegative(),
  normalizedUnit: normalizedUnitSchema,
  rawTranscript: z.string().optional(),
  confidence: z.number().finite().min(0).max(1).optional(),
});

export const voiceParseResponseSchema = z.object({
  item: parsedVoiceItemSchema,
  source: z.enum(["gemini", "local"]),
});

export type VoiceParseResponse = z.infer<typeof voiceParseResponseSchema>;

export const geminiRawExtractionSchema = z.object({
  noItem: z.boolean().optional(),
  name: z.string().nullable().optional(),
  canonicalName: z.string().nullable().optional(),
  canonicalKey: z.string().nullable().optional(),
  brand: z.string().nullable().optional(),
  quantity: z.number().finite().nonnegative().optional(),
  unit: unitTypeSchema.optional(),
  unitPrice: z.number().finite().nonnegative().optional(),
  totalPrice: z.number().finite().nonnegative().optional(),
  rawTranscript: z.string().nullable().optional(),
  confidence: z.number().finite().min(0).max(1).nullable().optional(),
});

export type GeminiRawExtraction = z.infer<typeof geminiRawExtractionSchema>;
