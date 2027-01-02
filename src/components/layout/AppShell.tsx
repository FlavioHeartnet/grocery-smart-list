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
      <header className="mx-auto flex w-full max-w-lg items-end justify-between gap-3 px-4 pt-[calc(1.25rem+env(safe-area-inset-top))] pb-3">
        <div className="min-w-0">
          <h1 className="title-lg truncate text-[1.875rem]">{title}</h1>
          <p className="meta truncate">
            {subtitle ?? household?.name ?? "Seu grupo"}
          </p>
        </div>
        {headerRight}
      </header>

      {connectionNote && (
        <p
          role="status"
          className="mx-auto w-full max-w-lg bg-slate-100 px-4 py-2 text-sm"
        >
          {connectionNote}
        </p>
      )}

      {syncError && (
        <div
          role="alert"
          className="note-error mx-auto flex w-full max-w-lg items-center justify-between gap-2 py-1 pl-4 text-[0.9375rem]"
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

      <main className="mx-auto w-full max-w-lg flex-1 px-4 pt-4 pb-10">
        {children}
      </main>

      <nav
        aria-label="Navegação principal"
        className="sticky bottom-0 z-30 border-t border-slate-300 bg-white pb-[env(safe-area-inset-bottom)]"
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
                className={`-mt-px flex min-h-15 flex-1 flex-col items-center justify-center gap-0.5 border-t-[3px] text-sm focus-visible:-outline-offset-4 ${
                  active
                    ? "border-slate-900 font-bold text-slate-900"
                    : "border-transparent font-medium text-slate-500"
                }`}
              >
                <Icon className="h-6 w-6" aria-hidden="true" />
                {item.label}
              </Link>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
