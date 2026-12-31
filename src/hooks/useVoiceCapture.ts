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
  maxDurationMs?: number;
}

export interface UseVoiceCaptureResult {
  status: VoiceCaptureStatus;
  errorMessage: string | null;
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
  maxDurationMs = 15_000,
}: UseVoiceCaptureOptions): UseVoiceCaptureResult {
  const [status, setStatus] = useState<VoiceCaptureStatus>("idle");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isSpeechSupported, setIsSpeechSupported] = useState<boolean>(false);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const recognitionRef = useRef<BrowserSpeechRecognition | null>(null);
  const maxDurationTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const preferSpeechFallbackRef = useRef<boolean>(false);
  const unmountedRef = useRef<boolean>(false);

  // Keep latest callbacks/props in refs so async handlers never read stale closures
  const existingProductsRef = useRef<ExistingProductRef[]>(existingProducts);
  existingProductsRef.current = existingProducts;

  const isOnlineRef = useRef<boolean | undefined>(isOnline);
  isOnlineRef.current = isOnline;

  const onItemParsedRef = useRef(onItemParsed);
  onItemParsedRef.current = onItemParsed;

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
      if (maxDurationTimerRef.current) {
        clearTimeout(maxDurationTimerRef.current);
        maxDurationTimerRef.current = null;
      }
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
      if (mediaStreamRef.current) {
        for (const track of mediaStreamRef.current.getTracks()) {
          track.stop();
        }
        mediaStreamRef.current = null;
      }
      if (recognitionRef.current) {
        try {
          recognitionRef.current.abort();
        } catch {
          // ignore cleanup errors
        }
        recognitionRef.current = null;
      }
    };
  }, []);

  const clearMaxTimer = useCallback(() => {
    if (maxDurationTimerRef.current) {
      clearTimeout(maxDurationTimerRef.current);
      maxDurationTimerRef.current = null;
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

  const clearError = useCallback(() => {
    setErrorMessage(null);
    setStatus((prev) => (prev === "error" ? "idle" : prev));
  }, []);

  const parseTranscript = useCallback(
    async (transcript: string): Promise<ParsedVoiceItem | null> => {
      const cleaned = transcript.trim();
      if (!cleaned) {
        return null;
      }

      setErrorMessage(null);
      setStatus("processing");

      const products = existingProductsRef.current;
      const online = resolveOnlineState(isOnlineRef.current);
      let parsedItem: ParsedVoiceItem | null = null;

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

      try {
        await onItemParsedRef.current(parsedItem);
        if (!unmountedRef.current) {
          setStatus("idle");
        }
        return parsedItem;
      } catch (err) {
        if (!unmountedRef.current) {
          setStatus("error");
          setErrorMessage(
            err instanceof Error
              ? err.message
              : "Não foi possível adicionar o item falado."
          );
        }
        return null;
      }
    },
    []
  );

  const startSpeechRecognition = useCallback((): boolean => {
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      return false;
    }

    try {
      const recognition = new Ctor();
      recognition.lang = "pt-BR";
      recognition.continuous = false;
      recognition.interimResults = false;
      recognition.maxAlternatives = 1;

      let handledResult = false;

      recognition.onresult = (event) => {
        const transcript = event.results?.[0]?.[0]?.transcript?.trim() ?? "";
        if (transcript) {
          handledResult = true;
          void parseTranscript(transcript);
        }
      };

      recognition.onerror = (event) => {
        recognitionRef.current = null;
        if (unmountedRef.current) return;
        if (event.error === "no-speech" || event.error === "aborted") {
          setStatus("idle");
          return;
        }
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
        if (!handledResult) {
          setStatus((prev) => (prev === "listening" ? "idle" : prev));
        }
      };

      recognitionRef.current = recognition;
      setErrorMessage(null);
      setStatus("listening");
      recognition.start();
      return true;
    } catch {
      return false;
    }
  }, [parseTranscript]);

  const startVoice = useCallback(async () => {
    if (status === "listening" || status === "processing") {
      return;
    }

    setErrorMessage(null);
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

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (unmountedRef.current) {
        for (const track of stream.getTracks()) {
          track.stop();
        }
        return;
      }

      mediaStreamRef.current = stream;
      audioChunksRef.current = [];

      const mimeType = negotiateAudioMimeType();
      const recorder = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream);

      recorder.ondataavailable = (event: BlobEvent) => {
        if (event.data && event.data.size > 0) {
          audioChunksRef.current.push(event.data);
        }
      };

      recorder.onerror = () => {
        clearMaxTimer();
        stopMediaStream();
        mediaRecorderRef.current = null;
        if (unmountedRef.current) return;
        if (!startSpeechRecognition()) {
          setStatus("error");
          setErrorMessage(
            "Erro ao gravar áudio. Tente novamente ou use a frase rápida."
          );
        }
      };

      recorder.onstop = () => {
        clearMaxTimer();
        stopMediaStream();
        mediaRecorderRef.current = null;

        if (unmountedRef.current) {
          return;
        }

        const chunks = audioChunksRef.current;
        audioChunksRef.current = [];

        if (chunks.length === 0) {
          setStatus("idle");
          return;
        }

        const finalMime = recorder.mimeType || mimeType || "audio/webm";
        const audioBlob = new Blob(chunks, { type: finalMime });
        const formData = new FormData();
        formData.append(
          "audio",
          audioBlob,
          `voice.${extensionForMime(finalMime)}`
        );
        formData.append(
          "existingProducts",
          JSON.stringify(existingProductsRef.current)
        );

        setStatus("processing");

        void fetch("/api/voice/parse", {
          method: "POST",
          body: formData,
        })
          .then(async (response) => {
            if (response.ok) {
              const payload = (await response.json()) as {
                item?: ParsedVoiceItem;
              };
              if (payload?.item) {
                await onItemParsedRef.current(payload.item);
                if (!unmountedRef.current) {
                  setStatus("idle");
                }
                return;
              }
            }

            if (response.status === 503 || response.status >= 500) {
              preferSpeechFallbackRef.current = true;
              if (!unmountedRef.current && startSpeechRecognition()) {
                return;
              }
            }

            if (!unmountedRef.current) {
              setStatus("error");
              setErrorMessage(
                response.status === 503
                  ? "Transcrição em nuvem não configurada. Fale novamente (modo navegador) ou digite a frase rápida."
                  : "Não foi possível entender o áudio. Tente novamente ou digite a frase."
              );
            }
          })
          .catch(() => {
            preferSpeechFallbackRef.current = true;
            if (!unmountedRef.current && startSpeechRecognition()) {
              return;
            }
            if (!unmountedRef.current) {
              setStatus("error");
              setErrorMessage(
                "Sem conexão com o servidor de voz. Use o modo navegador ou digite a frase."
              );
            }
          });
      };

      mediaRecorderRef.current = recorder;
      setStatus("listening");
      recorder.start();

      clearMaxTimer();
      maxDurationTimerRef.current = setTimeout(() => {
        if (
          mediaRecorderRef.current &&
          mediaRecorderRef.current.state === "recording"
        ) {
          mediaRecorderRef.current.stop();
        }
      }, maxDurationMs);
    } catch (err) {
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
  }, [clearMaxTimer, maxDurationMs, startSpeechRecognition, status, stopMediaStream]);

  const stopVoice = useCallback(() => {
    clearMaxTimer();
    if (
      mediaRecorderRef.current &&
      mediaRecorderRef.current.state === "recording"
    ) {
      mediaRecorderRef.current.stop();
      return;
    }
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // ignore stop errors
      }
    }
  }, [clearMaxTimer]);

  const toggleVoice = useCallback(() => {
    if (status === "listening") {
      stopVoice();
    } else if (status !== "processing") {
      void startVoice();
    }
  }, [startVoice, status, stopVoice]);

  return {
    status,
    errorMessage,
    startVoice,
    stopVoice,
    toggleVoice,
    parseTranscript,
    isSpeechSupported,
    clearError,
  };
}
