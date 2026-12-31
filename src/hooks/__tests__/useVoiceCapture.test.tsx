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

  it("pre-creates AudioContext before getUserMedia and flushes audio on stopVoice when AudioContext stays suspended (iOS Safari C2)", async () => {
    const callOrder: string[] = [];
    const resumeMock = vi.fn(() => {
      callOrder.push("audioContext.resume");
      return Promise.resolve();
    });
    const closeMock = vi.fn(() => Promise.resolve());

    class MockSuspendedAudioContext {
      state: AudioContextState = "suspended";
      constructor() {
        callOrder.push("audioContext.new");
      }
      resume = resumeMock;
      close = closeMock;
      createMediaStreamSource = vi.fn(() => ({ connect: vi.fn() }));
      createAnalyser = vi.fn(() => ({
        fftSize: 1024,
        getByteTimeDomainData: vi.fn((arr: Uint8Array) => arr.fill(128)),
      }));
    }

    let recorderInstance: {
      state: string;
      mimeType: string;
      ondataavailable: ((e: { data: Blob }) => void) | null;
      onstop: (() => void) | null;
      onerror: (() => void) | null;
      start: () => void;
      stop: () => void;
    } | null = null;

    class MockMediaRecorder {
      static isTypeSupported = vi.fn(() => true);
      state = "inactive";
      mimeType = "audio/webm";
      ondataavailable: ((e: { data: Blob }) => void) | null = null;
      onstop: (() => void) | null = null;
      onerror: (() => void) | null = null;
      start = vi.fn(() => {
        this.state = "recording";
      });
      stop = vi.fn(() => {
        this.state = "inactive";
        this.ondataavailable?.({
          data: new Blob(["recorded-bytes"], { type: "audio/webm" }),
        });
        this.onstop?.();
      });
      constructor() {
        recorderInstance = this;
      }
    }

    const originalAudioCtx = (window as unknown as { AudioContext?: unknown })
      .AudioContext;
    const originalMediaRecorder = globalThis.MediaRecorder;
    const originalMediaDevices = navigator.mediaDevices;
    const originalFetch = globalThis.fetch;

    try {
      (window as unknown as { AudioContext?: unknown }).AudioContext =
        MockSuspendedAudioContext;
      (globalThis as unknown as { MediaRecorder: unknown }).MediaRecorder =
        MockMediaRecorder;
      Object.defineProperty(navigator, "mediaDevices", {
        configurable: true,
        value: {
          getUserMedia: vi.fn(async () => {
            callOrder.push("getUserMedia");
            return { getTracks: () => [{ stop: vi.fn() }] };
          }),
        },
      });

      const fetchMock = vi.fn(async () => ({
        ok: true,
        status: 200,
        json: async () => ({ item: null, noItem: true, source: "gemini" }),
      }));
      (globalThis as unknown as { fetch: unknown }).fetch = fetchMock;

      const onItemParsed = vi.fn();
      const { result } = renderHook(() =>
        useVoiceCapture({
          isOnline: true,
          onItemParsed,
        })
      );

      await act(async () => {
        await result.current.startVoice();
      });

      expect(callOrder.slice(0, 3)).toEqual([
        "audioContext.new",
        "audioContext.resume",
        "getUserMedia",
      ]);
      expect(recorderInstance).not.toBeNull();

      // Stop voice while AudioContext remained suspended -> must still flush & upload!
      await act(async () => {
        result.current.stopVoice();
      });

      expect(fetchMock).toHaveBeenCalledTimes(1);
      // Because server returned { item: null, noItem: true }, no item is added and no error is shown
      expect(onItemParsed).not.toHaveBeenCalled();
      expect(result.current.errorMessage).toBeNull();
    } finally {
      (window as unknown as { AudioContext?: unknown }).AudioContext =
        originalAudioCtx;
      (globalThis as unknown as { MediaRecorder: unknown }).MediaRecorder =
        originalMediaRecorder;
      Object.defineProperty(navigator, "mediaDevices", {
        configurable: true,
        value: originalMediaDevices,
      });
      (globalThis as unknown as { fetch: unknown }).fetch = originalFetch;
    }
  });

  it("caps consecutive fast SpeechRecognition restarts to prevent infinite loops (I10)", async () => {
    vi.useFakeTimers();
    let instance: MockSpeechRecognitionInstance | null = null;
    let startCount = 0;

    class MockFastEndingSpeechRecognition
      implements MockSpeechRecognitionInstance
    {
      lang = "";
      continuous = false;
      interimResults = false;
      maxAlternatives = 1;
      onresult: ((event: unknown) => void) | null = null;
      onerror: ((event: unknown) => void) | null = null;
      onend: (() => void) | null = null;
      start = vi.fn(() => {
        startCount += 1;
      });
      stop = vi.fn();
      abort = vi.fn();

      constructor() {
        // eslint-disable-next-line @typescript-eslint/no-this-alias
        instance = this;
      }
    }

    (window as unknown as { SpeechRecognition?: unknown }).SpeechRecognition =
      MockFastEndingSpeechRecognition;

    try {
      const { result } = renderHook(() =>
        useVoiceCapture({
          isOnline: false,
          onItemParsed: vi.fn(),
        })
      );

      await act(async () => {
        await result.current.startVoice();
      });

      expect(startCount).toBe(1);

      // Simulate 5 immediate onend events (<500ms)
      for (let i = 0; i < 5; i++) {
        act(() => {
          instance?.onend?.();
        });
        act(() => {
          vi.advanceTimersByTime(150);
        });
      }

      // Should have stopped restarting and transitioned to error
      expect(result.current.status).toBe("error");
      expect(result.current.errorMessage).toContain("interrompido");
      const countAfterCap = startCount;

      act(() => {
        vi.advanceTimersByTime(2000);
      });
      expect(startCount).toBe(countAfterCap);
    } finally {
      vi.useRealTimers();
    }
  });
});
