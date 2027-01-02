"use client";

import React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  ChartNoAxesColumn,
  Loader2,
  ShoppingBasket,
  Users,
  X,
} from "lucide-react";
import { AuthScreen } from "@/components/auth/AuthScreen";
import { AppIcon } from "@/components/layout/AppIcon";
import { useApp } from "@/context/AppContext";

interface AppShellProps {
  title?: string;
  subtitle?: string;
  headerRight?: React.ReactNode;
  children: React.ReactNode;
}

const NAV_ITEMS = [
  {
    href: "/",
    label: "Compras",
    icon: ShoppingBasket,
    isActive: (pathname: string) =>
      pathname === "/" || pathname.startsWith("/trips"),
  },
  {
    href: "/dashboard",
    label: "Gastos",
    icon: ChartNoAxesColumn,
    isActive: (pathname: string) => pathname.startsWith("/dashboard"),
  },
  {
    href: "/household",
    label: "Família",
    icon: Users,
    isActive: (pathname: string) => pathname.startsWith("/household"),
  },
] as const;

export function AppShell({
  title = "Lista Smart",
  subtitle,
  headerRight,
  children,
}: AppShellProps) {
  const pathname = usePathname() ?? "/";
  const {
    user,
    household,
    isOnline,
    isDemoMode,
    isLoading,
    syncError,
    clearSyncError,
  } = useApp();

  if (isLoading) {
    return (
      <div className="flex min-h-[100dvh] items-center justify-center gap-3 px-4">
        <Loader2 className="h-6 w-6 animate-spin" aria-hidden="true" />
        <p>Carregando suas compras...</p>
      </div>
    );
  }

  if (!user) {
    return <AuthScreen />;
  }

  // Only says something when the answer is not "saved and synced".
  const connectionNote = !isOnline
    ? isDemoMode
      ? "Sem internet. Tudo continua salvo neste celular."
      : "Sem internet. Fica salvo no celular e sincroniza quando o sinal voltar."
    : isDemoMode
      ? "Modo local: salvo só neste aparelho."
      : null;

  return (
    <div className="flex min-h-[100dvh] flex-col">
      <header className="hero">
        <div className="mx-auto flex w-full max-w-lg items-center justify-between gap-3 px-5 pt-[calc(1.5rem+env(safe-area-inset-top))] pb-6">
          <div className="min-w-0">
            <h1 className="title-xl truncate">{title}</h1>
            <p className="mt-0.5 truncate text-sm font-medium text-slate-500">
              {subtitle ?? household?.name ?? "Seu grupo"}
            </p>
          </div>
          {headerRight ?? (
            <span className="tile h-12 w-12 bg-white" aria-hidden="true">
              <AppIcon size={28} />
            </span>
          )}
        </div>
      </header>

      {connectionNote && (
        <p
          role="status"
          className="mx-auto w-full max-w-lg px-5 pt-4 text-sm text-slate-500"
        >
          {connectionNote}
        </p>
      )}

      {syncError && (
        <div
          role="alert"
          className="note-error mx-auto mt-4 flex w-[calc(100%-2rem)] max-w-[30rem] items-center justify-between gap-2 rounded-2xl py-1 pl-4 text-sm"
        >
          <p className="py-2">{syncError}</p>
          <button
            type="button"
            onClick={clearSyncError}
            aria-label="Fechar aviso de sincronização"
            className="icon-btn"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>
      )}

      <main className="mx-auto w-full max-w-lg flex-1 px-4 pt-5 pb-10">
        {children}
      </main>

      <nav
        aria-label="Navegação principal"
        className="dock sticky bottom-0 z-30 pb-[env(safe-area-inset-bottom)]"
      >
        <div className="mx-auto flex max-w-lg">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = item.isActive(pathname);
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={`flex min-h-18 flex-1 flex-col items-center justify-center gap-1 text-xs focus-visible:-outline-offset-4 ${
                  active
                    ? "font-semibold text-slate-900"
                    : "font-medium text-slate-500"
                }`}
              >
                <span
                  className={`flex h-8 w-14 items-center justify-center rounded-full ${
                    active ? "bg-amber-400" : ""
                  }`}
                >
                  <Icon className="h-5.5 w-5.5" aria-hidden="true" />
                </span>
                {item.label}
              </Link>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
