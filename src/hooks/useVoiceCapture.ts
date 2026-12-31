"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { parsePortugueseUtterance } from "@/lib/voice/localParser";
import type { ExistingProductRef } from "@/lib/voice/schema";
import type { ParsedVoiceItem } from "@/types/grocery";

export type VoiceCaptureStatus = "idle" | "listening" | "processing" | "error";

export interface UseVoiceCaptureOptions {
  existingProducts?: ExistingProductRef[];
  isOnline?: boolean;
  onItemParsed: (item: ParsedVoiceItem) => void | Promise<void>;
  /** Maximum duration of a single spoken item segment before auto-flushing (ms). */
  maxDurationMs?: number;
  /** Silence duration after speech that triggers automatic item submission (ms). */
  silencePauseMs?: number;
  /** RMS amplitude threshold (0..1) above which audio is considered speech. */
  speechThreshold?: number;
}

export interface UseVoiceCaptureResult {
  status: VoiceCaptureStatus;
  errorMessage: string | null;
  pendingCount: number;
  isSpeechDetected: boolean;
  startVoice: () => Promise<void>;
  stopVoice: () => void;
  toggleVoice: () => void;
  parseTranscript: (transcript: string) => Promise<ParsedVoiceItem | null>;
  isSpeechSupported: boolean;
  clearError: () => void;
}

interface BrowserSpeechRecognitionAlternative {
  transcript: string;
}

interface BrowserSpeechRecognitionResult {
  0: BrowserSpeechRecognitionAlternative;
  isFinal?: boolean;
  length: number;
}

interface BrowserSpeechRecognitionEvent {
  resultIndex?: number;
  results: {
    [index: number]: BrowserSpeechRecognitionResult;
    length: number;
  };
}

interface BrowserSpeechRecognitionErrorEvent {
  error: string;
}

interface BrowserSpeechRecognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((event: BrowserSpeechRecognitionEvent) => void) | null;
  onerror: ((event: BrowserSpeechRecognitionErrorEvent) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type BrowserSpeechRecognitionCtor = new () => BrowserSpeechRecognition;

const PREFERRED_AUDIO_MIMES = [
  "audio/webm;codecs=opus",
  "audio/webm",
  "audio/mp4",
] as const;

const VAD_POLL_MS = 100;
const MIN_SPEECH_MS = 250;
const IDLE_ROTATE_MS = 10_000;
const MAX_FAST_RESTARTS = 5;
const FAST_RESTART_WINDOW_MS = 500;

export function negotiateAudioMimeType(): string | undefined {
  if (
    typeof MediaRecorder === "undefined" ||
    typeof MediaRecorder.isTypeSupported !== "function"
  ) {
    return undefined;
  }

  for (const mime of PREFERRED_AUDIO_MIMES) {
    if (MediaRecorder.isTypeSupported(mime)) {
      return mime;
    }
  }

  return undefined;
}

function getSpeechRecognitionCtor(): BrowserSpeechRecognitionCtor | null {
  if (typeof window === "undefined") {
    return null;
  }
  const win = window as unknown as {
    SpeechRecognition?: BrowserSpeechRecognitionCtor;
    webkitSpeechRecognition?: BrowserSpeechRecognitionCtor;
  };
  return win.SpeechRecognition ?? win.webkitSpeechRecognition ?? null;
}

function getAudioContextCtor(): (new () => AudioContext) | null {
  if (typeof window === "undefined") {
    return null;
  }
  const win = window as unknown as {
    AudioContext?: new () => AudioContext;
    webkitAudioContext?: new () => AudioContext;
  };
  return win.AudioContext ?? win.webkitAudioContext ?? null;
}

function resolveOnlineState(override?: boolean): boolean {
  if (typeof override === "boolean") {
    return override;
  }
  if (typeof navigator !== "undefined" && typeof navigator.onLine === "boolean") {
    return navigator.onLine;
  }
  return true;
}

function extensionForMime(mimeType: string): string {
  if (mimeType.includes("mp4")) {
    return "m4a";
  }
  if (mimeType.includes("ogg")) {
    return "ogg";
  }
  return "webm";
}

export function useVoiceCapture({
  existingProducts = [],
  isOnline,
  onItemParsed,
  maxDurationMs = 12_000,
  silencePauseMs = 1_600,
  speechThreshold = 0.025,
}: UseVoiceCaptureOptions): UseVoiceCaptureResult {
  const [status, setStatus] = useState<VoiceCaptureStatus>("idle");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isSpeechSupported, setIsSpeechSupported] = useState<boolean>(false);
  const [pendingCount, setPendingCount] = useState<number>(0);
  const [isSpeechDetected, setIsSpeechDetected] = useState<boolean>(false);

  const isSessionActiveRef = useRef<boolean>(false);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const vadActiveRef = useRef<boolean>(false);
  const noiseFloorRef = useRef<number | null>(null);
  const vadIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const recognitionRef = useRef<BrowserSpeechRecognition | null>(null);
  const recognitionRestartTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null
  );
  const recognitionStartedAtRef = useRef<number>(0);
  const consecutiveFastRestartsRef = useRef<number>(0);
  const preferSpeechFallbackRef = useRef<boolean>(false);
  const pendingCountRef = useRef<number>(0);
  const unmountedRef = useRef<boolean>(false);

  // Per-segment VAD state
  const segmentHasSpeechRef = useRef<boolean>(false);
  const segmentSpeechMsRef = useRef<number>(0);
  const segmentSilenceMsRef = useRef<number>(0);
  const segmentElapsedMsRef = useRef<number>(0);
  const discardNextStopRef = useRef<boolean>(false);

  // Keep latest callbacks/props in refs so async handlers never read stale closures
  const existingProductsRef = useRef<ExistingProductRef[]>(existingProducts);
  existingProductsRef.current = existingProducts;

  const isOnlineRef = useRef<boolean | undefined>(isOnline);
  isOnlineRef.current = isOnline;

  const onItemParsedRef = useRef(onItemParsed);
  onItemParsedRef.current = onItemParsed;

  useEffect(() => {
    if (isOnline === true) {
      preferSpeechFallbackRef.current = false;
    }
  }, [isOnline]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const handleOnline = () => {
      preferSpeechFallbackRef.current = false;
    };
    window.addEventListener("online", handleOnline);
    return () => {
      window.removeEventListener("online", handleOnline);
    };
  }, []);

  const syncPendingDelta = useCallback((delta: number) => {
    pendingCountRef.current = Math.max(0, pendingCountRef.current + delta);
    if (unmountedRef.current) return;
    setPendingCount(pendingCountRef.current);
    if (pendingCountRef.current === 0 && !isSessionActiveRef.current) {
      setStatus((prev) => (prev === "processing" ? "idle" : prev));
    }
  }, []);

  const clearVad = useCallback(() => {
    vadActiveRef.current = false;
    noiseFloorRef.current = null;
    if (vadIntervalRef.current) {
      clearInterval(vadIntervalRef.current);
      vadIntervalRef.current = null;
    }
    if (audioContextRef.current) {
      try {
        void audioContextRef.current.close();
      } catch {
        // ignore close errors
      }
      audioContextRef.current = null;
    }
    if (!unmountedRef.current) {
      setIsSpeechDetected(false);
    }
  }, []);

  const stopMediaStream = useCallback(() => {
    if (mediaStreamRef.current) {
      for (const track of mediaStreamRef.current.getTracks()) {
        track.stop();
      }
      mediaStreamRef.current = null;
    }
  }, []);

  const clearRecognitionRestartTimer = useCallback(() => {
    if (recognitionRestartTimerRef.current) {
      clearTimeout(recognitionRestartTimerRef.current);
      recognitionRestartTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    unmountedRef.current = false;
    const hasMediaRecorder =
      typeof window !== "undefined" &&
      typeof navigator !== "undefined" &&
      Boolean(navigator.mediaDevices?.getUserMedia) &&
      typeof MediaRecorder !== "undefined";
    const hasSpeechRecognition = getSpeechRecognitionCtor() !== null;
    setIsSpeechSupported(hasMediaRecorder || hasSpeechRecognition);

    return () => {
      unmountedRef.current = true;
      isSessionActiveRef.current = false;
      discardNextStopRef.current = true;
      clearVad();
      clearRecognitionRestartTimer();
      if (
        mediaRecorderRef.current &&
        mediaRecorderRef.current.state === "recording"
      ) {
        try {
          mediaRecorderRef.current.stop();
        } catch {
          // ignore cleanup errors
        }
      }
      stopMediaStream();
      if (recognitionRef.current) {
        try {
          recognitionRef.current.abort();
        } catch {
          // ignore cleanup errors
        }
        recognitionRef.current = null;
      }
    };
  }, [clearRecognitionRestartTimer, clearVad, stopMediaStream]);

  const clearError = useCallback(() => {
    setErrorMessage(null);
    setStatus((prev) => (prev === "error" ? "idle" : prev));
  }, []);

  const parseTranscriptInternal = useCallback(
    async (
      transcript: string,
      keepListening: boolean
    ): Promise<ParsedVoiceItem | null> => {
      const cleaned = transcript.trim();
      if (!cleaned) {
        return null;
      }

      if (!unmountedRef.current) {
        setErrorMessage(null);
        if (!keepListening) {
          setStatus("processing");
        }
      }
      syncPendingDelta(1);

      const products = existingProductsRef.current;
      const online = resolveOnlineState(isOnlineRef.current);
      let parsedItem: ParsedVoiceItem | null = null;

      try {
        if (online && typeof fetch === "function") {
          try {
            const response = await fetch("/api/voice/parse", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                transcript: cleaned,
                existingProducts: products,
              }),
            });
            if (response.ok) {
              const payload = (await response.json()) as {
                item?: ParsedVoiceItem;
              };
              if (payload?.item) {
                parsedItem = payload.item;
              }
            }
          } catch {
            // Fall back seamlessly to local PT-BR parser below
          }
        }

        if (!parsedItem) {
          parsedItem = parsePortugueseUtterance(cleaned, products);
        }

        await onItemParsedRef.current(parsedItem);
        return parsedItem;
      } catch (err) {
        if (!unmountedRef.current) {
          if (!keepListening) {
            setStatus("error");
          }
          setErrorMessage(
            err instanceof Error
              ? err.message
              : "Não foi possível adicionar o item falado."
          );
        }
        return null;
      } finally {
        syncPendingDelta(-1);
        if (!unmountedRef.current && !keepListening && pendingCountRef.current === 0) {
          setStatus((prev) => (prev === "processing" ? "idle" : prev));
        }
      }
    },
    [syncPendingDelta]
  );

  const parseTranscript = useCallback(
    (transcript: string) => parseTranscriptInternal(transcript, false),
    [parseTranscriptInternal]
  );

  const startSpeechRecognition = useCallback((): boolean => {
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      return false;
    }

    try {
      isSessionActiveRef.current = true;
      const recognition = new Ctor();
      recognition.lang = "pt-BR";
      recognition.continuous = true;
      recognition.interimResults = true;
      recognition.maxAlternatives = 1;

      let lastProcessedIndex = -1;

      recognition.onresult = (event) => {
        consecutiveFastRestartsRef.current = 0;
        const startIdx = Math.max(0, event.resultIndex ?? 0);
        let sawInterim = false;
        for (let i = startIdx; i < event.results.length; i++) {
          const result = event.results[i];
          if (!result) continue;
          const transcript = result[0]?.transcript?.trim() ?? "";
          if (!transcript) continue;

          if (result.isFinal) {
            if (i > lastProcessedIndex) {
              lastProcessedIndex = i;
              if (!unmountedRef.current) {
                setIsSpeechDetected(false);
              }
              void parseTranscriptInternal(transcript, true);
            }
          } else {
            sawInterim = true;
          }
        }
        if (sawInterim && !unmountedRef.current) {
          setIsSpeechDetected(true);
        }
      };

      recognition.onerror = (event) => {
        if (unmountedRef.current) return;
        if (event.error === "no-speech" || event.error === "aborted") {
          return;
        }
        isSessionActiveRef.current = false;
        recognitionRef.current = null;
        setIsSpeechDetected(false);
        setStatus("error");
        setErrorMessage(
          event.error === "not-allowed"
            ? "Permissão do microfone negada. Use a frase rápida ou + Manual."
            : "Não foi possível ouvir sua voz. Tente novamente ou digite a frase."
        );
      };

      recognition.onend = () => {
        recognitionRef.current = null;
        if (unmountedRef.current) return;
        setIsSpeechDetected(false);
        if (isSessionActiveRef.current) {
          const elapsed = Date.now() - recognitionStartedAtRef.current;
          if (elapsed < FAST_RESTART_WINDOW_MS) {
            consecutiveFastRestartsRef.current += 1;
          } else {
            consecutiveFastRestartsRef.current = 0;
          }

          if (consecutiveFastRestartsRef.current >= MAX_FAST_RESTARTS) {
            isSessionActiveRef.current = false;
            setStatus("error");
            setErrorMessage(
              "O reconhecimento de voz foi interrompido repetidamente. Tente novamente ou use a frase rápida."
            );
            return;
          }

          clearRecognitionRestartTimer();
          recognitionRestartTimerRef.current = setTimeout(() => {
            if (isSessionActiveRef.current && !unmountedRef.current) {
              startSpeechRecognition();
            }
          }, 150);
          return;
        }
        setStatus(pendingCountRef.current > 0 ? "processing" : "idle");
      };

      recognitionRef.current = recognition;
      setErrorMessage(null);
      setStatus("listening");
      recognitionStartedAtRef.current = Date.now();
      recognition.start();
      return true;
    } catch {
      isSessionActiveRef.current = false;
      return false;
    }
  }, [clearRecognitionRestartTimer, parseTranscriptInternal]);

  const uploadAudioSegment = useCallback(
    async (audioBlob: Blob, mimeType: string) => {
      const formData = new FormData();
      formData.append("audio", audioBlob, `voice.${extensionForMime(mimeType)}`);
      formData.append(
        "existingProducts",
        JSON.stringify(existingProductsRef.current)
      );

      const switchActiveSessionToSpeech = (): boolean => {
        if (!isSessionActiveRef.current || unmountedRef.current) {
          return false;
        }
        clearVad();
        if (
          mediaRecorderRef.current &&
          mediaRecorderRef.current.state === "recording"
        ) {
          discardNextStopRef.current = true;
          try {
            mediaRecorderRef.current.stop();
          } catch {
            // ignore
          }
        }
        stopMediaStream();
        consecutiveFastRestartsRef.current = 0;
        return startSpeechRecognition();
      };

      syncPendingDelta(1);
      try {
        const response = await fetch("/api/voice/parse", {
          method: "POST",
          body: formData,
        });

        if (response.ok) {
          const payload = (await response.json()) as {
            item?: ParsedVoiceItem | null;
            noItem?: boolean;
          };
          if (payload?.noItem || !payload?.item) {
            return;
          }
          await onItemParsedRef.current(payload.item);
          return;
        }

        if (response.status === 503 || response.status >= 500) {
          preferSpeechFallbackRef.current = true;
          if (switchActiveSessionToSpeech()) {
            return;
          }
        }

        if (!unmountedRef.current) {
          setErrorMessage(
            response.status === 503
              ? "Transcrição em nuvem indisponível. Alternando para modo navegador."
              : "Não foi possível entender esse trecho. Continue falando ou tente novamente."
          );
        }
      } catch {
        preferSpeechFallbackRef.current = true;
        if (switchActiveSessionToSpeech()) {
          return;
        }
        if (!unmountedRef.current) {
          setErrorMessage(
            "Sem conexão com o servidor de voz. Use o modo navegador ou digite a frase."
          );
        }
      } finally {
        syncPendingDelta(-1);
      }
    },
    [clearVad, startSpeechRecognition, stopMediaStream, syncPendingDelta]
  );

  const startNextMediaSegment = useCallback(
    (stream: MediaStream, mimeType: string | undefined) => {
      if (!isSessionActiveRef.current || unmountedRef.current) {
        return;
      }

      const chunks: Blob[] = [];
      segmentHasSpeechRef.current = false;
      segmentSpeechMsRef.current = 0;
      segmentSilenceMsRef.current = 0;
      segmentElapsedMsRef.current = 0;
      discardNextStopRef.current = false;

      const recorder = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream);

      recorder.ondataavailable = (event: BlobEvent) => {
        if (event.data && event.data.size > 0) {
          chunks.push(event.data);
        }
      };

      recorder.onerror = () => {
        mediaRecorderRef.current = null;
        if (unmountedRef.current) return;
        clearVad();
        stopMediaStream();
        isSessionActiveRef.current = false;
        if (!startSpeechRecognition()) {
          setStatus("error");
          setErrorMessage(
            "Erro ao gravar áudio. Tente novamente ou use a frase rápida."
          );
        }
      };

      recorder.onstop = () => {
        const shouldDiscard = discardNextStopRef.current;
        discardNextStopRef.current = false;
        if (mediaRecorderRef.current === recorder) {
          mediaRecorderRef.current = null;
        }

        if (unmountedRef.current) {
          return;
        }

        if (!shouldDiscard && chunks.length > 0) {
          const finalMime = recorder.mimeType || mimeType || "audio/webm";
          const audioBlob = new Blob(chunks, { type: finalMime });
          void uploadAudioSegment(audioBlob, finalMime);
        }

        if (isSessionActiveRef.current && mediaStreamRef.current) {
          startNextMediaSegment(mediaStreamRef.current, mimeType);
        } else {
          clearVad();
          stopMediaStream();
          setStatus(pendingCountRef.current > 0 ? "processing" : "idle");
        }
      };

      mediaRecorderRef.current = recorder;
      recorder.start();
    },
    [clearVad, startSpeechRecognition, stopMediaStream, uploadAudioSegment]
  );

  const attachVad = useCallback(
    (stream: MediaStream, preCreatedCtx?: AudioContext | null) => {
      let ctx = preCreatedCtx ?? null;
      if (!ctx) {
        const AudioCtx = getAudioContextCtor();
        if (!AudioCtx) {
          vadActiveRef.current = false;
          return;
        }
        try {
          ctx = new AudioCtx();
        } catch {
          vadActiveRef.current = false;
          return;
        }
      }

      try {
        const source = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 1024;
        source.connect(analyser);
        audioContextRef.current = ctx;
        vadActiveRef.current = ctx.state === "running";
        noiseFloorRef.current = null;

        const data = new Uint8Array(analyser.fftSize);

        vadIntervalRef.current = setInterval(() => {
          if (!isSessionActiveRef.current) {
            return;
          }
          const isRunning = ctx.state === "running";
          vadActiveRef.current = isRunning;
          if (!isRunning) {
            return;
          }

          const activeRecorder = mediaRecorderRef.current;
          if (!activeRecorder || activeRecorder.state !== "recording") {
            return;
          }

          analyser.getByteTimeDomainData(data);
          let sumSquares = 0;
          for (let i = 0; i < data.length; i++) {
            const centered = (data[i] - 128) / 128;
            sumSquares += centered * centered;
          }
          const rms = Math.sqrt(sumSquares / data.length);

          const currentNoiseFloor = noiseFloorRef.current ?? rms;
          const effectiveThreshold = Math.max(
            speechThreshold,
            currentNoiseFloor * 2.4 + 0.015
          );
          const speakingNow = rms >= effectiveThreshold;

          if (noiseFloorRef.current === null) {
            noiseFloorRef.current = rms;
          } else if (!speakingNow) {
            noiseFloorRef.current = noiseFloorRef.current * 0.9 + rms * 0.1;
          }

          segmentElapsedMsRef.current += VAD_POLL_MS;

          if (speakingNow) {
            segmentSpeechMsRef.current += VAD_POLL_MS;
            segmentSilenceMsRef.current = 0;
            if (segmentSpeechMsRef.current >= MIN_SPEECH_MS) {
              segmentHasSpeechRef.current = true;
            }
            if (!unmountedRef.current) {
              setIsSpeechDetected(true);
            }
          } else {
            segmentSilenceMsRef.current += VAD_POLL_MS;
            if (!unmountedRef.current) {
              setIsSpeechDetected(false);
            }
          }

          // Case 1: User spoke and then paused -> auto-cut & send segment while keeping mic open!
          if (
            segmentHasSpeechRef.current &&
            (segmentSilenceMsRef.current >= silencePauseMs ||
              segmentElapsedMsRef.current >= maxDurationMs)
          ) {
            discardNextStopRef.current = false;
            try {
              activeRecorder.stop();
            } catch {
              // ignore stop error
            }
            return;
          }

          // Case 2: Long silence with no speech -> quietly rotate buffer without sending
          if (
            !segmentHasSpeechRef.current &&
            segmentElapsedMsRef.current >= IDLE_ROTATE_MS
          ) {
            discardNextStopRef.current = true;
            try {
              activeRecorder.stop();
            } catch {
              // ignore stop error
            }
          }
        }, VAD_POLL_MS);
      } catch {
        vadActiveRef.current = false;
        // If Web Audio API fails, continuous recording still works via manual Stop button
      }
    },
    [maxDurationMs, silencePauseMs, speechThreshold]
  );

  const startVoice = useCallback(async () => {
    if (isSessionActiveRef.current || status === "listening") {
      return;
    }

    setErrorMessage(null);
    consecutiveFastRestartsRef.current = 0;
    const online = resolveOnlineState(isOnlineRef.current);
    const canUseMediaRecorder =
      online &&
      !preferSpeechFallbackRef.current &&
      typeof navigator !== "undefined" &&
      Boolean(navigator.mediaDevices?.getUserMedia) &&
      typeof MediaRecorder !== "undefined";

    if (!canUseMediaRecorder) {
      const started = startSpeechRecognition();
      if (!started) {
        setStatus("error");
        setErrorMessage(
          "Captura de voz indisponível neste navegador. Use a frase rápida ou + Manual."
        );
      }
      return;
    }

    // Create and resume AudioContext synchronously within the user gesture
    // before awaiting getUserMedia so iOS Safari unlocks Web Audio for VAD.
    let preCreatedCtx: AudioContext | null = null;
    const AudioCtx = getAudioContextCtor();
    if (AudioCtx) {
      try {
        preCreatedCtx = new AudioCtx();
        if (typeof preCreatedCtx.resume === "function") {
          void preCreatedCtx.resume();
        }
      } catch {
        preCreatedCtx = null;
      }
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (unmountedRef.current) {
        for (const track of stream.getTracks()) {
          track.stop();
        }
        if (preCreatedCtx) {
          try {
            void preCreatedCtx.close();
          } catch {
            // ignore close errors
          }
        }
        return;
      }

      isSessionActiveRef.current = true;
      mediaStreamRef.current = stream;
      const mimeType = negotiateAudioMimeType();

      setStatus("listening");
      startNextMediaSegment(stream, mimeType);
      attachVad(stream, preCreatedCtx);
    } catch (err) {
      if (preCreatedCtx) {
        try {
          void preCreatedCtx.close();
        } catch {
          // ignore close errors
        }
      }
      stopMediaStream();
      const errName =
        err instanceof DOMException || err instanceof Error ? err.name : "";
      if (errName !== "NotAllowedError" && startSpeechRecognition()) {
        return;
      }
      setStatus("error");
      setErrorMessage(
        errName === "NotAllowedError"
          ? "Permissão do microfone negada. Use a frase rápida ou + Manual."
          : "Microfone indisponível. Use a frase rápida ou + Manual."
      );
    }
  }, [
    attachVad,
    startNextMediaSegment,
    startSpeechRecognition,
    status,
    stopMediaStream,
  ]);

  const stopVoice = useCallback(() => {
    isSessionActiveRef.current = false;
    const vadWasActive = vadActiveRef.current;
    clearVad();
    clearRecognitionRestartTimer();

    if (
      mediaRecorderRef.current &&
      mediaRecorderRef.current.state === "recording"
    ) {
      // If VAD was active and no speech was detected in the trailing segment, discard it;
      // if VAD wasn't running (e.g. suspended AudioContext on iOS), always flush on stop.
      discardNextStopRef.current =
        vadWasActive && !segmentHasSpeechRef.current;
      try {
        mediaRecorderRef.current.stop();
      } catch {
        stopMediaStream();
        setStatus(pendingCountRef.current > 0 ? "processing" : "idle");
      }
      return;
    }

    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // ignore stop errors
      }
      return;
    }

    stopMediaStream();
    if (!unmountedRef.current) {
      setStatus(pendingCountRef.current > 0 ? "processing" : "idle");
    }
  }, [clearRecognitionRestartTimer, clearVad, stopMediaStream]);

  const toggleVoice = useCallback(() => {
    if (isSessionActiveRef.current || status === "listening") {
      stopVoice();
    } else {
      void startVoice();
    }
  }, [startVoice, status, stopVoice]);

  return {
    status,
    errorMessage,
    pendingCount,
    isSpeechDetected,
    startVoice,
    stopVoice,
    toggleVoice,
    parseTranscript,
    isSpeechSupported,
    clearError,
  };
}
