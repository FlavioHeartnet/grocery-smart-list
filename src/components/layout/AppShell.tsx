"use client";

import React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  AlertTriangle,
  BarChart3,
  Cloud,
  HardDrive,
  Loader2,
  ShoppingBasket,
  Users,
  WifiOff,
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
    label: "Dashboard",
    icon: BarChart3,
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
      <div className="min-h-[100dvh] bg-slate-50 flex flex-col items-center justify-center gap-3 px-4">
        <Loader2
          className="h-8 w-8 animate-spin text-emerald-600"
          aria-hidden="true"
        />
        <p className="text-sm font-medium text-slate-600">
          Carregando suas compras...
        </p>
      </div>
    );
  }

  if (!user) {
    return <AuthScreen />;
  }

  const resolvedSubtitle = subtitle ?? household?.name ?? "Seu grupo";

  return (
    <div className="min-h-[100dvh] bg-slate-50 text-slate-900">
      <header className="sticky top-0 z-30 border-b border-slate-200/90 bg-white/95 backdrop-blur supports-[backdrop-filter]:bg-white/85">
        <div className="mx-auto flex max-w-lg items-center justify-between gap-3 px-4 py-3">
          <div className="min-w-0 flex items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-600 text-white shadow-xs">
              <ShoppingBasket className="h-5 w-5" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h1 className="truncate text-base font-bold leading-tight text-slate-900">
                {title}
              </h1>
              <p className="truncate text-xs font-medium text-slate-500">
                {resolvedSubtitle}
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {headerRight}
            {!isOnline ? (
              <span
                role="status"
                className="inline-flex items-center gap-1.5 rounded-full border border-amber-300 bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-800"
              >
                <WifiOff className="h-3.5 w-3.5" aria-hidden="true" />
                Offline
              </span>
            ) : isDemoMode ? (
              <span
                role="status"
                className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-700"
              >
                <HardDrive className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                Modo local
              </span>
            ) : (
              <span
                role="status"
                className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700"
              >
                <Cloud className="h-3.5 w-3.5" aria-hidden="true" />
                Nuvem
              </span>
            )}
          </div>
        </div>
      </header>

      {syncError && (
        <div
          role="alert"
          className="mx-auto mt-3 max-w-lg px-4"
        >
          <div className="flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-800 shadow-xs">
            <AlertTriangle
              className="mt-0.5 h-4 w-4 shrink-0 text-rose-600"
              aria-hidden="true"
            />
            <p className="flex-1 leading-relaxed">{syncError}</p>
            <button
              type="button"
              onClick={clearSyncError}
              aria-label="Fechar aviso de sincronização"
              className="rounded-lg p-1 text-rose-600 transition hover:bg-rose-100"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}

      <main className="mx-auto max-w-lg px-4 pt-4 pb-28">{children}</main>

      <nav
        aria-label="Navegação principal"
        className="fixed inset-x-0 bottom-0 z-30 border-t border-slate-200 bg-white/95 backdrop-blur supports-[backdrop-filter]:bg-white/90 pb-[env(safe-area-inset-bottom)]"
      >
        <div className="mx-auto flex max-w-lg items-stretch justify-around px-2 py-1.5">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = item.isActive(pathname);
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={`flex min-h-12 flex-1 flex-col items-center justify-center gap-1 rounded-xl px-2 py-1 text-xs font-semibold transition ${
                  active
                    ? "bg-emerald-50 text-emerald-700"
                    : "text-slate-500 hover:bg-slate-50 hover:text-slate-800"
                }`}
              >
                <Icon
                  className={`h-5 w-5 ${
                    active ? "text-emerald-600" : "text-slate-400"
                  }`}
                  aria-hidden="true"
                />
                <span>{item.label}</span>
              </Link>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
