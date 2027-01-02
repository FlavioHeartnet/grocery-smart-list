"use client";

import React, { useState } from "react";
import { Loader2 } from "lucide-react";
import { useApp } from "@/context/AppContext";
import { AppIcon } from "@/components/layout/AppIcon";
import { isFirebaseConfigured } from "@/lib/firebase/client";

export function AuthScreen() {
  const {
    signInWithGoogle,
    signInWithEmail,
    signUpWithEmail,
    enterDemoMode,
    authError,
    clearAuthError,
  } = useApp();

  const firebaseReady = isFirebaseConfigured();

  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [localError, setLocalError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const displayedError = localError ?? authError;

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setLocalError(null);
    clearAuthError();

    if (!email.trim() || !password) {
      setLocalError("Preencha e-mail e senha para continuar.");
      return;
    }

    setSubmitting(true);
    try {
      if (mode === "signin") {
        await signInWithEmail(email, password);
      } else {
        await signUpWithEmail(email, password, displayName);
      }
    } catch {
      // authError is already populated by AppContext
    } finally {
      setSubmitting(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setLocalError(null);
    clearAuthError();
    setSubmitting(true);
    try {
      await signInWithGoogle();
    } catch {
      // authError is already populated by AppContext
    } finally {
      setSubmitting(false);
    }
  };

  const handleEnterDemo = async () => {
    setLocalError(null);
    clearAuthError();
    await enterDemoMode();
  };

  const switchMode = (next: "signin" | "signup") => {
    setMode(next);
    setLocalError(null);
    clearAuthError();
  };

  return (
    <main className="min-h-[100dvh] pb-10">
      <div className="hero">
        <div className="mx-auto max-w-md px-6 pt-[calc(3.5rem+env(safe-area-inset-top))] pb-10">
          <span className="tile mb-5 h-16 w-16 rounded-[1.25rem] bg-white">
            <AppIcon size={38} />
          </span>
          <h1 className="title-xl">Lista Smart</h1>
          <p className="mt-2">
            Fale o que pegou e quanto custa. O total da compra aparece na hora,
            mesmo sem sinal no mercado.
          </p>
        </div>
      </div>

      <div className="mx-auto flex max-w-md flex-col gap-5 px-5 pt-6">

      {displayedError && (
        <p role="alert" className="note note-error">
          {displayedError}
        </p>
      )}

      {firebaseReady ? (
        <>
          <button
            type="button"
            onClick={() => void handleGoogleSignIn()}
            disabled={submitting}
            className="btn btn-outline w-full"
          >
            Entrar com Google
          </button>

          <form
            onSubmit={handleSubmit}
            className="card space-y-4 p-5"
          >
            <h2 className="title-md">
              {mode === "signin" ? "Entrar com e-mail" : "Criar conta"}
            </h2>

            {mode === "signup" && (
              <div>
                <label htmlFor="auth-name" className="label">
                  Seu nome
                </label>
                <input
                  id="auth-name"
                  type="text"
                  autoComplete="name"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="Ex.: Ana"
                  className="field"
                />
              </div>
            )}

            <div>
              <label htmlFor="auth-email" className="label">
                E-mail
              </label>
              <input
                id="auth-email"
                type="email"
                autoComplete="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="field"
              />
            </div>

            <div>
              <label htmlFor="auth-password" className="label">
                Senha
              </label>
              <input
                id="auth-password"
                type="password"
                autoComplete={
                  mode === "signin" ? "current-password" : "new-password"
                }
                aria-describedby={
                  mode === "signup" ? "auth-password-hint" : undefined
                }
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="field"
              />
              {mode === "signup" && (
                <p id="auth-password-hint" className="meta mt-1">
                  Mínimo de 6 caracteres.
                </p>
              )}
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="btn btn-primary w-full"
            >
              {submitting && (
                <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
              )}
              {mode === "signin" ? "Entrar" : "Criar conta"}
            </button>
          </form>

          <div className="flex flex-col items-center">
            <button
              type="button"
              onClick={() =>
                switchMode(mode === "signin" ? "signup" : "signin")
              }
              className="btn btn-text"
            >
              {mode === "signin"
                ? "Não tenho conta, quero criar"
                : "Já tenho conta, quero entrar"}
            </button>
            <button
              type="button"
              onClick={() => void handleEnterDemo()}
              className="btn btn-text"
            >
              Testar no modo local
            </button>
          </div>
        </>
      ) : (
        <div className="space-y-3">
          <button
            type="button"
            onClick={() => void handleEnterDemo()}
            className="btn btn-primary w-full"
          >
            Continuar no modo local
          </button>
          <p className="meta">
            Suas compras ficam salvas só neste aparelho, sem conta e sem
            sincronizar com a família.
          </p>
        </div>
      )}
      </div>
    </main>
  );
}
