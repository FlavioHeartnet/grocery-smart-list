// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/receipt/ocr/route";
import * as geminiOcr from "@/lib/receipt/geminiOcr";
import { receiptOcrResponseSchema } from "@/lib/receipt/schema";

const VALID_JPEG_BYTES = new Uint8Array([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01,
  0x00, 0x00, 0x01,
]);

const VALID_PNG_BYTES = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
]);

const VALID_WEBP_BYTES = new Uint8Array([
  0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50,
]);

const VALID_HEIC_BYTES = new Uint8Array([
  0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x68, 0x65, 0x69, 0x63, 0x00,
  0x00, 0x00, 0x00,
]);

describe("POST /api/receipt/ocr", () => {
  const originalApiKey = process.env.GEMINI_API_KEY;

  beforeEach(() => {
    vi.restoreAllMocks();
    delete process.env.GEMINI_API_KEY;
  });

  afterEach(() => {
    if (originalApiKey === undefined) {
      delete process.env.GEMINI_API_KEY;
    } else {
      process.env.GEMINI_API_KEY = originalApiKey;
    }
  });

  it("returns HTTP 400 when image is missing", async () => {
    process.env.GEMINI_API_KEY = "test-server-key";

    const formData = new FormData();
    const req = new Request("http://localhost:3000/api/receipt/ocr", {
      method: "POST",
      headers: { "x-forwarded-for": "198.51.100.1" },
      body: formData,
    });

    const res = await POST(req);
    expect(res.status).toBe(400);

    const json = await res.json();
    expect(typeof json.error).toBe("string");
    expect(json.error.length).toBeGreaterThan(5);
  });

  it("returns HTTP 413 when image exceeds 4 MB", async () => {
    process.env.GEMINI_API_KEY = "test-server-key";

    const oversized = new Uint8Array(4 * 1024 * 1024 + 1);
    oversized.set(VALID_JPEG_BYTES, 0);
    const formData = new FormData();
    formData.append(
      "image",
      new Blob([oversized], { type: "image/jpeg" }),
      "huge-receipt.jpg"
    );

    const req = new Request("http://localhost:3000/api/receipt/ocr", {
      method: "POST",
      headers: { "x-forwarded-for": "198.51.100.2" },
      body: formData,
    });

    const res = await POST(req);
    expect(res.status).toBe(413);

    const json = await res.json();
    expect(typeof json.error).toBe("string");
    expect(json.error).toContain("4 MB");
  });

  it("returns HTTP 415 for unsupported MIME type", async () => {
    process.env.GEMINI_API_KEY = "test-server-key";

    const formData = new FormData();
    formData.append(
      "image",
      new Blob(["%PDF-1.4"], { type: "application/pdf" }),
      "nota.pdf"
    );

    const req = new Request("http://localhost:3000/api/receipt/ocr", {
      method: "POST",
      headers: { "x-forwarded-for": "198.51.100.3" },
      body: formData,
    });

    const res = await POST(req);
    expect(res.status).toBe(415);

    const json = await res.json();
    expect(typeof json.error).toBe("string");
  });

  it("returns HTTP 415 for spoofed image/jpeg with plain-text bytes", async () => {
    process.env.GEMINI_API_KEY = "test-server-key";

    const formData = new FormData();
    formData.append(
      "image",
      new Blob(["this is plain text masquerading as a jpeg file"], {
        type: "image/jpeg",
      }),
      "spoofed.jpg"
    );

    const req = new Request("http://localhost:3000/api/receipt/ocr", {
      method: "POST",
      headers: { "x-forwarded-for": "198.51.100.8" },
      body: formData,
    });

    const res = await POST(req);
    expect(res.status).toBe(415);

    const json = await res.json();
    expect(typeof json.error).toBe("string");
  });

  it("accepts empty file.type when payload has valid HEIC magic bytes", async () => {
    process.env.GEMINI_API_KEY = "test-server-key";

    const spy = vi
      .spyOn(geminiOcr, "extractReceiptWithGemini")
      .mockResolvedValue({
        supermarketName: "Mercado Central",
        items: [
          {
            name: "Leite Integral",
            quantity: 1,
            unit: "l",
            unitPrice: 5.5,
            totalPrice: 5.5,
          },
        ],
        receiptTotal: 5.5,
      });

    const formData = new FormData();
    formData.append("image", new Blob([VALID_HEIC_BYTES], { type: "" }), "IMG_1234.HEIC");

    const req = new Request("http://localhost:3000/api/receipt/ocr", {
      method: "POST",
      headers: { "x-forwarded-for": "198.51.100.9" },
      body: formData,
    });

    const res = await POST(req);
    expect(res.status).toBe(200);
    expect(spy).toHaveBeenCalledWith(
      expect.objectContaining({
        image: {
          mimeType: "image/heic",
          dataBase64: Buffer.from(VALID_HEIC_BYTES).toString("base64"),
        },
      })
    );
  });

  it("returns HTTP 503 when GEMINI_API_KEY is not set", async () => {
    const formData = new FormData();
    formData.append(
      "image",
      new Blob([VALID_JPEG_BYTES], { type: "image/jpeg" }),
      "cupom.jpg"
    );

    const req = new Request("http://localhost:3000/api/receipt/ocr", {
      method: "POST",
      headers: { "x-forwarded-for": "198.51.100.4" },
      body: formData,
    });

    const res = await POST(req);
    expect(res.status).toBe(503);

    const json = await res.json();
    expect(json.error).toContain("GEMINI_API_KEY");
  });

  it("returns HTTP 200 with normalized items, brand, supermarketName, and receiptTotal on valid receipt image", async () => {
    process.env.GEMINI_API_KEY = "test-server-key";

    const spy = vi
      .spyOn(geminiOcr, "extractReceiptWithGemini")
      .mockResolvedValue({
        supermarketName: "Supermercado Guanabara",
        date: "2026-05-14",
        items: [
          {
            name: "Leite Condensado",
            brand: "Moça",
            quantity: 2,
            unit: "un",
            unitPrice: 6.49,
            totalPrice: 0,
            rawLine: "LEITE COND MOCA 395G 2 UN x 6,49",
          },
          {
            name: "Queijo Mussarela",
            brand: "",
            quantity: 0.5,
            unit: "kg",
            unitPrice: 0,
            totalPrice: 24.5,
            rawLine: "QJO MUSSARELA 0,500KG 24,50",
          },
        ],
        receiptTotal: 37.48,
        confidence: 0.94,
        notes: null,
      });

    const formData = new FormData();
    formData.append(
      "image",
      new Blob([VALID_JPEG_BYTES], { type: "image/jpg" }),
      "cupom.jpg"
    );
    formData.append(
      "existingProducts",
      JSON.stringify([
        { canonicalKey: "leite-condensado", canonicalName: "Leite Condensado" },
      ])
    );

    const req = new Request("http://localhost:3000/api/receipt/ocr", {
      method: "POST",
      headers: { "x-forwarded-for": "198.51.100.5" },
      body: formData,
    });

    const res = await POST(req);
    expect(res.status).toBe(200);
    expect(spy).toHaveBeenCalledWith(
      expect.objectContaining({
        apiKey: "test-server-key",
        image: {
          mimeType: "image/jpeg",
          dataBase64: Buffer.from(VALID_JPEG_BYTES).toString("base64"),
        },
        existingProducts: [
          { canonicalKey: "leite-condensado", canonicalName: "Leite Condensado" },
        ],
      })
    );

    const json = await res.json();
    const parsed = receiptOcrResponseSchema.parse(json);

    expect(parsed.source).toBe("gemini");
    expect(parsed.receipt.supermarketName).toBe("Supermercado Guanabara");
    expect(parsed.receipt.date).toBe("2026-05-14");
    expect(parsed.receipt.receiptTotal).toBe(37.48);
    expect(parsed.receipt.items).toHaveLength(2);
    expect(parsed.receipt.items[0]).toEqual({
      name: "Leite Condensado",
      brand: "Moça",
      quantity: 2,
      unit: "un",
      unitPrice: 6.49,
      totalPrice: 12.98,
      rawLine: "LEITE COND MOCA 395G 2 UN x 6,49",
    });
    expect(parsed.receipt.items[1]).toEqual({
      name: "Queijo Mussarela",
      brand: undefined,
      quantity: 0.5,
      unit: "kg",
      unitPrice: 49,
      totalPrice: 24.5,
      rawLine: "QJO MUSSARELA 0,500KG 24,50",
    });
  });

  it("falls back to summing item totals when Gemini returns receiptTotal: 0", async () => {
    process.env.GEMINI_API_KEY = "test-server-key";

    vi.spyOn(geminiOcr, "extractReceiptWithGemini").mockResolvedValue({
      supermarketName: "Assaí Atacadista",
      items: [
        {
          name: "Arroz Tipo 1",
          brand: "Camil",
          quantity: 1,
          unit: "pct",
          unitPrice: 27.9,
          totalPrice: 27.9,
        },
        {
          name: "Café Torrado",
          brand: "Pilão",
          quantity: 2,
          unit: "un",
          unitPrice: 18.5,
          totalPrice: 37,
        },
      ],
      receiptTotal: 0,
    });

    const formData = new FormData();
    formData.append(
      "image",
      new Blob([VALID_PNG_BYTES], { type: "image/png" }),
      "cupom.png"
    );

    const req = new Request("http://localhost:3000/api/receipt/ocr", {
      method: "POST",
      headers: { "x-forwarded-for": "198.51.100.6" },
      body: formData,
    });

    const res = await POST(req);
    expect(res.status).toBe(200);

    const json = await res.json();
    const parsed = receiptOcrResponseSchema.parse(json);

    expect(parsed.receipt.receiptTotal).toBe(64.9);
    expect(parsed.receipt.items).toHaveLength(2);
  });

  it("returns HTTP 502 when Gemini throws", async () => {
    process.env.GEMINI_API_KEY = "test-server-key";

    vi.spyOn(geminiOcr, "extractReceiptWithGemini").mockRejectedValue(
      new Error("Gemini API timeout")
    );

    const formData = new FormData();
    formData.append(
      "image",
      new Blob([VALID_WEBP_BYTES], { type: "image/webp" }),
      "cupom.webp"
    );

    const req = new Request("http://localhost:3000/api/receipt/ocr", {
      method: "POST",
      headers: { "x-forwarded-for": "198.51.100.7" },
      body: formData,
    });

    const res = await POST(req);
    expect(res.status).toBe(502);

    const json = await res.json();
    expect(typeof json.error).toBe("string");
    expect(json.error.length).toBeGreaterThan(5);
  });

  it("returns HTTP 429 when a single IP exceeds 20 requests in 60s", async () => {
    const ip = "203.0.113.42";
    let lastStatus = 400;

    for (let i = 0; i < 21; i++) {
      const formData = new FormData();
      const req = new Request("http://localhost:3000/api/receipt/ocr", {
        method: "POST",
        headers: { "x-forwarded-for": ip },
        body: formData,
      });
      const res = await POST(req);
      lastStatus = res.status;
    }

    expect(lastStatus).toBe(429);
  });
});
