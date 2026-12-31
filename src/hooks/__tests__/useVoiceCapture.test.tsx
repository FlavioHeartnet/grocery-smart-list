import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useVoiceCapture } from "../useVoiceCapture";
import type { ParsedVoiceItem } from "@/types/grocery";

interface MockSpeechRecognitionInstance {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((event: unknown) => void) | null;
  onerror: ((event: unknown) => void) | null;
  onend: (() => void) | null;
  start: ReturnType<typeof vi.fn>;
  stop: ReturnType<typeof vi.fn>;
  abort: ReturnType<typeof vi.fn>;
}

describe("useVoiceCapture continuous mode", () => {
  const originalSpeechRecognition = (
    window as unknown as { SpeechRecognition?: unknown }
  ).SpeechRecognition;
  const originalWebkitSpeechRecognition = (
    window as unknown as { webkitSpeechRecognition?: unknown }
  ).webkitSpeechRecognition;

  afterEach(() => {
    (window as unknown as { SpeechRecognition?: unknown }).SpeechRecognition =
      originalSpeechRecognition;
    (
      window as unknown as { webkitSpeechRecognition?: unknown }
    ).webkitSpeechRecognition = originalWebkitSpeechRecognition;
    vi.restoreAllMocks();
  });

  it("keeps microphone open in continuous mode and inserts multiple items automatically across pauses", async () => {
    let instance: MockSpeechRecognitionInstance | null = null;

    class MockSpeechRecognition implements MockSpeechRecognitionInstance {
      lang = "";
      continuous = false;
      interimResults = false;
      maxAlternatives = 1;
      onresult: ((event: unknown) => void) | null = null;
      onerror: ((event: unknown) => void) | null = null;
      onend: (() => void) | null = null;
      start = vi.fn();
      stop = vi.fn(() => {
        this.onend?.();
      });
      abort = vi.fn();

      constructor() {
        // eslint-disable-next-line @typescript-eslint/no-this-alias
        instance = this;
      }
    }

    (window as unknown as { SpeechRecognition?: unknown }).SpeechRecognition =
      MockSpeechRecognition;

    const received: ParsedVoiceItem[] = [];
    const { result } = renderHook(() =>
      useVoiceCapture({
        isOnline: false, // force SpeechRecognition + localParser path
        onItemParsed: (item) => {
          received.push(item);
        },
      })
    );

    await act(async () => {
      await result.current.startVoice();
    });

    expect(result.current.status).toBe("listening");
    expect(instance).not.toBeNull();
    expect(instance!.continuous).toBe(true);
    expect(instance!.interimResults).toBe(true);

    // First spoken phrase after a pause (isFinal: true)
    await act(async () => {
      instance!.onresult?.({
        resultIndex: 0,
        results: {
          0: { 0: { transcript: "café 15,90" }, isFinal: true, length: 1 },
          length: 1,
        },
      });
    });

    // Mic stays open & listening for the next phrase!
    expect(result.current.status).toBe("listening");
    expect(received).toHaveLength(1);
    expect(received[0].name).toBe("Café");
    expect(received[0].totalPrice).toBe(15.9);

    // Second spoken phrase without tapping the mic button again
    await act(async () => {
      instance!.onresult?.({
        resultIndex: 1,
        results: {
          0: { 0: { transcript: "café 15,90" }, isFinal: true, length: 1 },
          1: {
            0: { transcript: "lata de leite condensado Italak três unidades quatro e cinquenta cada unidade" },
            isFinal: true,
            length: 1,
          },
          length: 2,
        },
      });
    });

    expect(result.current.status).toBe("listening");
    expect(received).toHaveLength(2);
    expect(received[1].name).toBe("Leite Condensado");
    expect(received[1].brand).toBe("Italac");
    expect(received[1].quantity).toBe(3);
    expect(received[1].unitPrice).toBe(4.5);
    expect(received[1].totalPrice).toBe(13.5);

    // Tapping stop ends the continuous session cleanly
    act(() => {
      result.current.stopVoice();
    });
    expect(result.current.status).toBe("idle");
  });
});
