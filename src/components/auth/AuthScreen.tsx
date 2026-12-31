"use client";

import React, { useState } from "react";
import {
  AlertCircle,
  Loader2,
  LogIn,
  ShoppingCart,
  Sparkles,
  UserPlus,
} from "lucide-react";
import { useApp } from "@/context/AppContext";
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

  return (
    <div className="min-h-[100dvh] bg-gradient-to-b from-emerald-50/70 via-slate-50 to-slate-100 px-4 py-8 flex flex-col items-center justify-center">
      <div className="w-full max-w-md space-y-6">
        <div className="text-center space-y-3">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-600 text-white shadow-md shadow-emerald-600/20">
            <ShoppingCart className="h-7 w-7" aria-hidden="true" />
          </div>
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900">
              Lista Smart
            </h1>
            <p className="mt-1 text-sm text-slate-600">
              Lista de compras por voz, offline no mercado e sincronizada com a
              sua família.
            </p>
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm space-y-5">
          {displayedError && (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-3 text-sm text-rose-800"
            >
              <AlertCircle
                className="mt-0.5 h-4 w-4 shrink-0 text-rose-600"
                aria-hidden="true"
              />
              <span>{displayedError}</span>
            </div>
          )}

          {firebaseReady ? (
            <>
              <button
                type="button"
                onClick={handleGoogleSignIn}
                disabled={submitting}
                className="flex min-h-12 w-full items-center justify-center gap-2.5 rounded-xl border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-800 shadow-xs transition hover:bg-slate-50 active:scale-[0.99] disabled:opacity-60"
              >
                {submitting ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : (
                  <LogIn className="h-4 w-4 text-emerald-600" aria-hidden="true" />
                )}
                Entrar com Google
              </button>

              <div className="relative flex items-center">
                <div className="flex-grow border-t border-slate-200" />
                <span className="mx-3 text-xs font-medium uppercase tracking-wide text-slate-400">
                  ou com e-mail
                </span>
                <div className="flex-grow border-t border-slate-200" />
              </div>

              <div className="grid grid-cols-2 rounded-xl bg-slate-100 p-1">
                <button
                  type="button"
                  onClick={() => {
                    setMode("signin");
                    setLocalError(null);
                    clearAuthError();
                  }}
                  className={`min-h-10 rounded-lg text-sm font-semibold transition ${
                    mode === "signin"
                      ? "bg-white text-slate-900 shadow-xs"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  Entrar
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMode("signup");
                    setLocalError(null);
                    clearAuthError();
                  }}
                  className={`min-h-10 rounded-lg text-sm font-semibold transition ${
                    mode === "signup"
                      ? "bg-white text-slate-900 shadow-xs"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  Criar conta
                </button>
              </div>

              <form onSubmit={handleSubmit} className="space-y-3.5">
                {mode === "signup" && (
                  <div className="space-y-1.5">
                    <label
                      htmlFor="auth-name"
                      className="block text-sm font-medium text-slate-700"
                    >
                      Seu nome
                    </label>
                    <input
                      id="auth-name"
                      type="text"
                      autoComplete="name"
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      placeholder="Ex.: Ana"
                      className="min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3.5 text-base text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
                    />
                  </div>
                )}

                <div className="space-y-1.5">
                  <label
                    htmlFor="auth-email"
                    className="block text-sm font-medium text-slate-700"
                  >
                    E-mail
                  </label>
                  <input
                    id="auth-email"
                    type="email"
                    autoComplete="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="voce@exemplo.com"
                    className="min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3.5 text-base text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
                  />
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="auth-password"
                    className="block text-sm font-medium text-slate-700"
                  >
                    Senha
                  </label>
                  <input
                    id="auth-password"
                    type="password"
                    autoComplete={
                      mode === "signin" ? "current-password" : "new-password"
                    }
                    required
                    minLength={6}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Mínimo de 6 caracteres"
                    className="min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3.5 text-base text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
                  />
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 text-base font-semibold text-white shadow-xs transition hover:bg-emerald-700 active:scale-[0.99] disabled:opacity-60"
                >
                  {submitting ? (
                    <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
                  ) : mode === "signin" ? (
                    <LogIn className="h-5 w-5" aria-hidden="true" />
                  ) : (
                    <UserPlus className="h-5 w-5" aria-hidden="true" />
                  )}
                  {mode === "signin" ? "Entrar" : "Criar conta"}
                </button>
              </form>

              <div className="border-t border-slate-100 pt-4">
                <button
                  type="button"
                  onClick={handleEnterDemo}
                  className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50/70 px-4 text-sm font-semibold text-emerald-800 transition hover:bg-emerald-100/70"
                >
                  <Sparkles className="h-4 w-4" aria-hidden="true" />
                  Testar no modo local
                </button>
              </div>
            </>
          ) : (
            <div className="space-y-4">
              <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-4 text-sm text-emerald-900">
                <p className="font-semibold">Modo local pronto para uso</p>
                <p className="mt-1 text-emerald-800/90">
                  Suas compras e histórico de preços são salvos localmente neste
                  dispositivo. Configure o Firebase depois quando quiser
                  sincronizar na nuvem.
                </p>
              </div>
              <button
                type="button"
                onClick={handleEnterDemo}
                className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 text-base font-semibold text-white shadow-xs transition hover:bg-emerald-700 active:scale-[0.99]"
              >
                <Sparkles className="h-5 w-5" aria-hidden="true" />
                Continuar no modo local
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
