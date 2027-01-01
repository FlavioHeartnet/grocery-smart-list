"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  ChevronRight,
  Loader2,
  Plus,
  ShoppingBag,
  Store,
  Trash2,
} from "lucide-react";
import { AppShell } from "@/components/layout/AppShell";
import { SwipeableItemRow } from "@/components/trip/SwipeableItemRow";
import { useApp } from "@/context/AppContext";
import { formatBRL, formatDateBR } from "@/lib/normalization";
import type { ShoppingTrip } from "@/types/grocery";

function isFromPreviousCalendarDay(
  isoDate: string,
  now: Date = new Date()
): boolean {
  const parsed = new Date(isoDate);
  if (Number.isNaN(parsed.getTime())) {
    return false;
  }
  const startOfToday = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate()
  );
  return parsed.getTime() < startOfToday.getTime();
}

function formatItemCount(count: number): string {
  return count === 1 ? "1 item" : `${count} itens`;
}

function HomeContent() {
  const router = useRouter();
  const { user, household, trips, repository } = useApp();

  const [supermarketName, setSupermarketName] = useState("");
  const [creating, setCreating] = useState(false);
  const [finalizingId, setFinalizingId] = useState<string | null>(null);
  const [openSwipeTripId, setOpenSwipeTripId] = useState<string | null>(null);
  const [pendingDeleteTrip, setPendingDeleteTrip] =
    useState<ShoppingTrip | null>(null);
  const [deletingTripId, setDeletingTripId] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!pendingDeleteTrip) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !deletingTripId) {
        setPendingDeleteTrip(null);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [pendingDeleteTrip, deletingTripId]);

  const recentSupermarkets = useMemo(() => {
    const seen = new Set<string>();
    const names: string[] = [];
    for (const trip of trips) {
      const name = trip.supermarketName?.trim();
      if (!name) continue;
      const key = name.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        names.push(name);
      }
      if (names.length >= 6) break;
    }
    return names;
  }, [trips]);

  const activeTrips = useMemo(
    () => trips.filter((t) => t.status === "active"),
    [trips]
  );

  const completedTrips = useMemo(
    () => trips.filter((t) => t.status === "completed").slice(0, 10),
    [trips]
  );

  const staleActiveTrip = useMemo<ShoppingTrip | undefined>(
    () => activeTrips.find((t) => isFromPreviousCalendarDay(t.startedAt)),
    [activeTrips]
  );

  const handleCreateTrip = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!household || !user || creating) return;

    setCreating(true);
    setErrorMessage(null);
    try {
      const trimmed = supermarketName.trim();
      const trip = await repository.createTrip(household.id, {
        ...(trimmed ? { supermarketName: trimmed } : {}),
        createdBy: user.uid,
      });
      setSupermarketName("");
      router.push(`/trips/${trip.id}`);
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : "Não foi possível iniciar a compra."
      );
      setCreating(false);
    }
  };

  const handleFinalizeStaleTrip = async (tripId: string) => {
    if (!household || finalizingId) return;
    setFinalizingId(tripId);
    setErrorMessage(null);
    try {
      await repository.completeTrip(household.id, tripId);
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : "Não foi possível finalizar a compra."
      );
    } finally {
      setFinalizingId(null);
    }
  };

  const handleConfirmDeleteTrip = async () => {
    if (!household || !pendingDeleteTrip || deletingTripId) return;
    const tripToDelete = pendingDeleteTrip;
    setDeletingTripId(tripToDelete.id);
    setErrorMessage(null);
    try {
      await repository.deleteTrip(household.id, tripToDelete.id);
      setPendingDeleteTrip(null);
      setOpenSwipeTripId((current) =>
        current === tripToDelete.id ? null : current
      );
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : "Não foi possível excluir a compra."
      );
      setPendingDeleteTrip(null);
    } finally {
      setDeletingTripId(null);
    }
  };

  return (
    <div className="space-y-5">
      {/* Previous-day active trip reminder banner */}
      {staleActiveTrip && (
        <section
          role="region"
          aria-label="Compra em aberto de dia anterior"
          className="rounded-2xl border border-amber-300 bg-amber-50 p-4 shadow-xs space-y-3"
        >
          <div className="flex items-start gap-3">
            <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-700">
              <AlertTriangle className="h-5 w-5" aria-hidden="true" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-bold text-amber-950">
                Você tem uma compra em aberto
              </p>
              <p className="mt-0.5 text-xs text-amber-900/90">
                <span className="font-semibold">
                  {staleActiveTrip.supermarketName || "Supermercado não informado"}
                </span>{" "}
                • iniciada em {formatDateBR(staleActiveTrip.startedAt)} •{" "}
                {formatItemCount(staleActiveTrip.itemCount)} (
                {formatBRL(staleActiveTrip.totalAmount)})
              </p>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => router.push(`/trips/${staleActiveTrip.id}`)}
              className="flex min-h-11 items-center justify-center gap-1.5 rounded-xl bg-amber-600 px-3 text-sm font-semibold text-white shadow-xs transition hover:bg-amber-700 active:scale-[0.99]"
            >
              Continuar
            </button>
            <button
              type="button"
              onClick={() => void handleFinalizeStaleTrip(staleActiveTrip.id)}
              disabled={finalizingId === staleActiveTrip.id}
              className="flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-amber-300 bg-white px-3 text-sm font-semibold text-amber-900 transition hover:bg-amber-100/60 active:scale-[0.99] disabled:opacity-60"
            >
              {finalizingId === staleActiveTrip.id ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
              )}
              Finalizar
            </button>
          </div>
        </section>
      )}

      {/* Prominent Nova Compra card */}
      <section className="rounded-2xl border border-emerald-200/80 bg-white p-5 shadow-sm space-y-4">
        <div className="flex items-center gap-2.5">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
            <ShoppingBag className="h-5 w-5" aria-hidden="true" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-slate-900">Nova Compra</h2>
            <p className="text-xs text-slate-500">
              Adicione itens falando ou digitando, mesmo sem internet.
            </p>
          </div>
        </div>

        <form onSubmit={handleCreateTrip} className="space-y-3.5">
          <div className="space-y-1.5">
            <label
              htmlFor="supermarket-input"
              className="block text-sm font-medium text-slate-700"
            >
              Supermercado (opcional)
            </label>
            <div className="relative">
              <Store
                className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
                aria-hidden="true"
              />
              <input
                id="supermarket-input"
                type="text"
                value={supermarketName}
                onChange={(e) => setSupermarketName(e.target.value)}
                placeholder="Ex.: Atacadão, Carrefour..."
                className="min-h-12 w-full rounded-xl border border-slate-300 bg-slate-50/50 pl-10 pr-3.5 text-base text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
              />
            </div>
          </div>

          {recentSupermarkets.length > 0 && (
            <div className="space-y-1.5">
              <p className="text-xs font-medium text-slate-500">
                Supermercados recentes
              </p>
              <div className="flex flex-wrap gap-2">
                {recentSupermarkets.map((market) => {
                  const isSelected =
                    supermarketName.trim().toLowerCase() ===
                    market.toLowerCase();
                  return (
                    <button
                      key={market}
                      type="button"
                      onClick={() =>
                        setSupermarketName(isSelected ? "" : market)
                      }
                      className={`min-h-9 rounded-full border px-3.5 text-xs font-semibold transition ${
                        isSelected
                          ? "border-emerald-600 bg-emerald-600 text-white"
                          : "border-slate-200 bg-slate-50 text-slate-700 hover:border-emerald-300 hover:bg-emerald-50 hover:text-emerald-800"
                      }`}
                    >
                      {market}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {errorMessage && (
            <p role="alert" className="text-sm font-medium text-rose-600">
              {errorMessage}
            </p>
          )}

          <button
            type="submit"
            disabled={creating || !household}
            className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 text-base font-semibold text-white shadow-sm shadow-emerald-600/20 transition hover:bg-emerald-700 active:scale-[0.99] disabled:opacity-60"
          >
            {creating ? (
              <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
            ) : (
              <Plus className="h-5 w-5" aria-hidden="true" />
            )}
            Nova Compra
          </button>
        </form>
      </section>

      {/* Active Trips */}
      {activeTrips.length > 0 && (
        <section
          aria-label="Compras em andamento"
          className="space-y-2.5"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold uppercase tracking-wide text-slate-500">
              Em andamento ({activeTrips.length})
            </h3>
          </div>
          <div className="space-y-2.5">
            {activeTrips.map((trip) => {
              const tripLabel = trip.supermarketName || "Compra em aberto";
              return (
                <div
                  key={trip.id}
                  className="overflow-hidden rounded-2xl border border-emerald-200 bg-white shadow-xs transition hover:border-emerald-400"
                >
                  <SwipeableItemRow
                    isOpen={openSwipeTripId === trip.id}
                    onOpenChange={(open) =>
                      setOpenSwipeTripId(open ? trip.id : null)
                    }
                    onDelete={() => setPendingDeleteTrip(trip)}
                    onTap={() => router.push(`/trips/${trip.id}`)}
                    itemName={tripLabel}
                  >
                    <div className="flex min-h-[72px] items-center justify-between gap-3 bg-white p-4 active:bg-slate-50">
                      <div className="min-w-0 space-y-1">
                        <div className="flex items-center gap-2">
                          <span className="truncate text-base font-bold text-slate-900">
                            {tripLabel}
                          </span>
                          <span className="shrink-0 rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-800">
                            Ativa
                          </span>
                        </div>
                        <p className="flex items-center gap-1.5 text-xs text-slate-500">
                          <Calendar
                            className="h-3.5 w-3.5"
                            aria-hidden="true"
                          />
                          <span>{formatDateBR(trip.startedAt)}</span>
                          <span>•</span>
                          <span>{formatItemCount(trip.itemCount)}</span>
                        </p>
                      </div>

                      <div className="flex shrink-0 items-center gap-1.5">
                        <span className="text-base font-bold text-emerald-700">
                          {formatBRL(trip.totalAmount)}
                        </span>
                        <ChevronRight
                          className="h-5 w-5 text-slate-400"
                          aria-hidden="true"
                        />
                      </div>
                    </div>
                  </SwipeableItemRow>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Completed Trips */}
      <section className="space-y-2.5">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-bold uppercase tracking-wide text-slate-500">
            Compras recentes
          </h3>
          {completedTrips.length > 0 && (
            <Link
              href="/dashboard"
              className="text-xs font-semibold text-emerald-700 hover:underline"
            >
              Ver dashboard
            </Link>
          )}
        </div>

        {completedTrips.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-white/70 p-6 text-center space-y-2">
            <p className="text-sm font-semibold text-slate-700">
              Nenhuma compra finalizada ainda
            </p>
            <p className="text-xs text-slate-500">
              Comece uma nova compra acima ou carregue dados de exemplo na aba{" "}
              <Link
                href="/household"
                className="font-semibold text-emerald-700 underline"
              >
                Família
              </Link>
              .
            </p>
          </div>
        ) : (
          <div className="space-y-2">
            {completedTrips.map((trip) => {
              const recStatus = trip.receiptReconciliation?.status;
              const recBadge =
                recStatus === "matched" || recStatus === "applied"
                  ? {
                      label: "Nota conferida",
                      className:
                        "border-emerald-200 bg-emerald-50 text-emerald-700",
                    }
                  : recStatus === "discrepancies"
                    ? {
                        label: "Divergência na nota",
                        className:
                          "border-amber-200 bg-amber-50 text-amber-800",
                      }
                    : null;

              return (
                <Link
                  key={trip.id}
                  href={`/trips/${trip.id}`}
                  className="flex min-h-[68px] items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs transition hover:border-slate-300 active:scale-[0.99]"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <p className="truncate text-sm font-bold text-slate-900">
                        {trip.supermarketName || "Compra sem mercado"}
                      </p>
                      {recBadge && (
                        <span
                          className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${recBadge.className}`}
                        >
                          {recBadge.label}
                        </span>
                      )}
                    </div>
                    <p className="flex items-center gap-1.5 text-xs text-slate-500">
                      <Calendar className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>
                        {formatDateBR(trip.completedAt ?? trip.startedAt)}
                      </span>
                      <span>•</span>
                      <span>{formatItemCount(trip.itemCount)}</span>
                    </p>
                  </div>

                  <div className="flex shrink-0 items-center gap-1.5">
                    <span className="text-sm font-bold text-slate-900">
                      {formatBRL(trip.totalAmount)}
                    </span>
                    <ChevronRight
                      className="h-4 w-4 text-slate-400"
                      aria-hidden="true"
                    />
                  </div>
                </Link>
              );
            })}
          </div>
        )}
      </section>

      {/* Delete Active Trip Confirmation Modal */}
      {pendingDeleteTrip && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 px-4 backdrop-blur-[1px]"
          onClick={() => {
            if (!deletingTripId) setPendingDeleteTrip(null);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="delete-trip-title"
            className="w-full max-w-sm rounded-2xl bg-white p-5 shadow-xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-rose-50 text-rose-600">
                <Trash2 className="h-5 w-5" aria-hidden="true" />
              </div>
              <div className="min-w-0 space-y-1">
                <h2
                  id="delete-trip-title"
                  className="text-base font-bold text-slate-900"
                >
                  Excluir compra em andamento?
                </h2>
                <p className="text-sm text-slate-600">
                  <span className="font-semibold text-slate-800">
                    {pendingDeleteTrip.supermarketName || "Compra em aberto"}
                  </span>{" "}
                  • {formatItemCount(pendingDeleteTrip.itemCount)} serão
                  removidos permanentemente.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                disabled={Boolean(deletingTripId)}
                onClick={() => setPendingDeleteTrip(null)}
                className="flex min-h-11 items-center justify-center rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 disabled:opacity-60"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={Boolean(deletingTripId)}
                onClick={() => void handleConfirmDeleteTrip()}
                className="flex min-h-11 items-center justify-center gap-1.5 rounded-xl bg-rose-600 px-4 text-sm font-semibold text-white shadow-xs transition hover:bg-rose-700 active:scale-[0.99] disabled:opacity-60"
              >
                {deletingTripId === pendingDeleteTrip.id ? (
                  <Loader2
                    className="h-4 w-4 animate-spin"
                    aria-hidden="true"
                  />
                ) : (
                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                )}
                Excluir compra
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function HomePage() {
  return (
    <AppShell title="Lista Smart">
      <HomeContent />
    </AppShell>
  );
}
