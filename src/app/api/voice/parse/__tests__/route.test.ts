// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/voice/parse/route";
import * as geminiParser from "@/lib/voice/geminiParser";
import { voiceParseResponseSchema } from "@/lib/voice/schema";

describe("POST /api/voice/parse", () => {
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

  it('falls back cleanly to localParser with HTTP 200 and source "local" when GEMINI_API_KEY is absent', async () => {
    const req = new Request("http://localhost:3000/api/voice/parse", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ transcript: "café 15,90" }),
    });

    const res = await POST(req);
    expect(res.status).toBe(200);

    const json = await res.json();
    const parsed = voiceParseResponseSchema.parse(json);

    expect(parsed.source).toBe("local");
    expect(parsed.item.quantity).toBe(1);
    expect(parsed.item.unitPrice).toBe(15.9);
    expect(parsed.item.totalPrice).toBe(15.9);
    expect(parsed.item.canonicalKey).toBe("cafe");
  });

  it("returns HTTP 400 with descriptive PT-BR error message on empty request", async () => {
    const req = new Request("http://localhost:3000/api/voice/parse", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ transcript: "   " }),
    });

    const res = await POST(req);
    expect(res.status).toBe(400);

    const json = await res.json();
    expect(typeof json.error).toBe("string");
    expect(json.error.length).toBeGreaterThan(5);
  });

  it("returns HTTP 503 with clear PT-BR error when audio is sent without GEMINI_API_KEY and without transcript", async () => {
    const formData = new FormData();
    formData.append(
      "audio",
      new Blob(["fake-audio-bytes"], { type: "audio/webm" }),
      "voice.webm"
    );

    const req = new Request("http://localhost:3000/api/voice/parse", {
      method: "POST",
      body: formData,
    });

    const res = await POST(req);
    expect(res.status).toBe(503);

    const json = await res.json();
    expect(json.error).toContain("GEMINI_API_KEY");
  });

  it('returns HTTP 200 with source "gemini" and computed normalizedUnitPrice when Gemini succeeds', async () => {
    process.env.GEMINI_API_KEY = "test-server-key";

    const spy = vi
      .spyOn(geminiParser, "extractItemWithGemini")
      .mockResolvedValue({
        name: "Queijo Mussarela",
        canonicalName: "Queijo Mussarela",
        quantity: 500,
        unit: "g",
        unitPrice: 22,
        totalPrice: 22,
        rawTranscript: "500 gramas de queijo mussarela 22 reais",
        confidence: 0.96,
      });

    const req = new Request("http://localhost:3000/api/voice/parse", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        transcript: "500 gramas de queijo mussarela 22 reais",
        existingProducts: [
          { canonicalKey: "queijo-mussarela", canonicalName: "Queijo Mussarela" },
        ],
      }),
    });

    const res = await POST(req);
    expect(res.status).toBe(200);
    expect(spy).toHaveBeenCalledTimes(1);

    const json = await res.json();
    const parsed = voiceParseResponseSchema.parse(json);

    expect(parsed.source).toBe("gemini");
    expect(parsed.item.canonicalKey).toBe("queijo-mussarela");
    expect(parsed.item.normalizedUnit).toBe("kg");
    expect(parsed.item.normalizedUnitPrice).toBe(44);
  });

  it("handles multipart/form-data with audio and falls back to transcript when Gemini throws", async () => {
    process.env.GEMINI_API_KEY = "test-server-key";

    vi.spyOn(geminiParser, "extractItemWithGemini").mockRejectedValue(
      new Error("Gemini timeout")
    );

    const formData = new FormData();
    formData.append(
      "audio",
      new Blob(["fake-audio-bytes"], { type: "audio/webm" }),
      "voice.webm"
    );
    formData.append("transcript", "arroz 5 quilos 28 reais");
    formData.append(
      "existingProducts",
      JSON.stringify([{ canonicalKey: "arroz", canonicalName: "Arroz" }])
    );

    const req = new Request("http://localhost:3000/api/voice/parse", {
      method: "POST",
      body: formData,
    });

    const res = await POST(req);
    expect(res.status).toBe(200);

    const json = await res.json();
    const parsed = voiceParseResponseSchema.parse(json);

    expect(parsed.source).toBe("local");
    expect(parsed.item.quantity).toBe(5);
    expect(parsed.item.unit).toBe("kg");
    expect(parsed.item.totalPrice).toBe(28);
    expect(parsed.item.normalizedUnitPrice).toBe(5.6);
  });

  it("forwards multipart audio bytes to Gemini and returns normalized item", async () => {
    process.env.GEMINI_API_KEY = "test-server-key";

    const spy = vi
      .spyOn(geminiParser, "extractItemWithGemini")
      .mockResolvedValue({
        name: "Leite Condensado Moça",
        canonicalName: "Leite Condensado",
        canonicalKey: "leite-condensado",
        brand: "Moça",
        quantity: 2,
        unit: "un",
        unitPrice: 6.5,
        totalPrice: 13,
        rawTranscript: "dois leites condensados Moça 6 e 50 cada",
        confidence: 0.98,
      });

    const formData = new FormData();
    formData.append(
      "audio",
      new Blob(["audio-payload"], { type: "audio/webm" }),
      "clip.webm"
    );
    formData.append(
      "existingProducts",
      JSON.stringify([
        { canonicalKey: "leite-condensado", canonicalName: "Leite Condensado" },
      ])
    );

    const req = new Request("http://localhost:3000/api/voice/parse", {
      method: "POST",
      body: formData,
    });

    const res = await POST(req);
    expect(res.status).toBe(200);
    expect(spy).toHaveBeenCalledWith(
      expect.objectContaining({
        apiKey: "test-server-key",
        audio: expect.objectContaining({
          mimeType: "audio/webm",
          dataBase64: Buffer.from("audio-payload").toString("base64"),
        }),
      })
    );

    const json = await res.json();
    const parsed = voiceParseResponseSchema.parse(json);
    expect(parsed.source).toBe("gemini");
    expect(parsed.item.canonicalKey).toBe("leite-condensado");
    expect(parsed.item.totalPrice).toBe(13);
    expect(parsed.item.normalizedUnitPrice).toBe(6.5);
  });

  it('strips codec parameters from audio MIME type ("audio/webm;codecs=opus" -> "audio/webm")', async () => {
    process.env.GEMINI_API_KEY = "test-server-key";

    const spy = vi
      .spyOn(geminiParser, "extractItemWithGemini")
      .mockResolvedValue({
        name: "Café",
        canonicalName: "Café",
        quantity: 1,
        unit: "un",
        unitPrice: 15.9,
        totalPrice: 15.9,
        rawTranscript: "café 15,90",
        confidence: 0.95,
      });

    const formData = new FormData();
    formData.append(
      "audio",
      new Blob(["opus-audio"], { type: "audio/webm;codecs=opus" }),
      "clip.webm"
    );

    const req = new Request("http://localhost:3000/api/voice/parse", {
      method: "POST",
      body: formData,
    });

    const res = await POST(req);
    expect(res.status).toBe(200);
    expect(spy).toHaveBeenCalledWith(
      expect.objectContaining({
        audio: expect.objectContaining({
          mimeType: "audio/webm",
        }),
      })
    );
  });

  it("returns HTTP 413 with PT-BR error when audio exceeds 4 MB", async () => {
    process.env.GEMINI_API_KEY = "test-server-key";

    const oversized = new Uint8Array(4 * 1024 * 1024 + 1);
    const formData = new FormData();
    formData.append(
      "audio",
      new Blob([oversized], { type: "audio/webm" }),
      "huge.webm"
    );

    const req = new Request("http://localhost:3000/api/voice/parse", {
      method: "POST",
      body: formData,
    });

    const res = await POST(req);
    expect(res.status).toBe(413);

    const json = await res.json();
    expect(typeof json.error).toBe("string");
    expect(json.error).toContain("4 MB");
  });

  it("returns HTTP 415 when audio MIME type is not in the allowlist", async () => {
    process.env.GEMINI_API_KEY = "test-server-key";

    const formData = new FormData();
    formData.append(
      "audio",
      new Blob(["not-audio"], { type: "text/plain" }),
      "notes.txt"
    );

    const req = new Request("http://localhost:3000/api/voice/parse", {
      method: "POST",
      body: formData,
    });

    const res = await POST(req);
    expect(res.status).toBe(415);

    const json = await res.json();
    expect(typeof json.error).toBe("string");
  });

  it("returns HTTP 400 when transcript exceeds 1000 characters", async () => {
    const req = new Request("http://localhost:3000/api/voice/parse", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ transcript: "a".repeat(1001) }),
    });

    const res = await POST(req);
    expect(res.status).toBe(400);
  });

  it("returns HTTP 200 with item: null and noItem: true when Gemini reports background noise", async () => {
    process.env.GEMINI_API_KEY = "test-server-key";

    vi.spyOn(geminiParser, "extractItemWithGemini").mockResolvedValue({
      noItem: true,
    });

    const formData = new FormData();
    formData.append(
      "audio",
      new Blob(["ambient-hum"], { type: "audio/webm" }),
      "noise.webm"
    );

    const req = new Request("http://localhost:3000/api/voice/parse", {
      method: "POST",
      body: formData,
    });

    const res = await POST(req);
    expect(res.status).toBe(200);

    const json = await res.json();
    expect(json).toEqual({
      item: null,
      noItem: true,
      source: "gemini",
    });
  });

  it("returns HTTP 429 when a single IP exceeds 60 requests in 60s", async () => {
    const ip = "203.0.113.99";
    let lastStatus = 200;

    for (let i = 0; i < 61; i++) {
      const req = new Request("http://localhost:3000/api/voice/parse", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-forwarded-for": ip,
        },
        body: JSON.stringify({ transcript: "café 15,90" }),
      });
      const res = await POST(req);
      lastStatus = res.status;
    }

    expect(lastStatus).toBe(429);
  });
});
