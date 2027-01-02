"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Loader2, Trash2 } from "lucide-react";
import { AppShell } from "@/components/layout/AppShell";
import { SwipeableItemRow } from "@/components/trip/SwipeableItemRow";
import { Price } from "@/components/ui/Price";
import { Sheet } from "@/components/ui/Sheet";
import { useApp } from "@/context/AppContext";
import { formatItemCount } from "@/lib/format";
import { formatDateBR } from "@/lib/normalization";
import type { ShoppingItem, ShoppingTrip } from "@/types/grocery";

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

function HomeContent() {
  const router = useRouter();
  const { user, household, trips, repository, isDemoMode } = useApp();

  const [supermarketName, setSupermarketName] = useState("");
  const [creating, setCreating] = useState(false);
  const [finalizingId, setFinalizingId] = useState<string | null>(null);
  const [openSwipeTripId, setOpenSwipeTripId] = useState<string | null>(null);
  const [pendingDeleteTrip, setPendingDeleteTrip] =
    useState<ShoppingTrip | null>(null);
  const [deletingTripId, setDeletingTripId] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [createError, setCreateError] = useState<string | null>(null);
  const [staleTripItems, setStaleTripItems] = useState<ShoppingItem[]>([]);
  const [confirmingFinalize, setConfirmingFinalize] = useState(false);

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

  // Loaded ahead of the tap so the unpriced warning never delays finalizing: if
  // the items cannot be read, the button still works, just without the warning.
  const staleTripId = staleActiveTrip?.id;
  useEffect(() => {
    setStaleTripItems([]);
    setConfirmingFinalize(false);
    if (!household?.id || !staleTripId) return;
    return repository.subscribeTripItems(
      household.id,
      staleTripId,
      setStaleTripItems,
      (err) => console.error("Failed to read the open trip's items:", err)
    );
  }, [household?.id, repository, staleTripId]);

  const staleUnpricedItems = staleTripItems.filter(
    (item) => !(item.totalPrice > 0)
  );

  // The reminder already shows the stale trip, so the list does not repeat it.
  const otherActiveTrips = activeTrips.filter((t) => t !== staleActiveTrip);

  const handleCreateTrip = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!household || !user || creating) return;

    setCreating(true);
    setCreateError(null);
    try {
      const trimmed = supermarketName.trim();
      const trip = await repository.createTrip(household.id, {
        ...(trimmed ? { supermarketName: trimmed } : {}),
        createdBy: user.uid,
      });
      setSupermarketName("");
      router.push(`/trips/${trip.id}`);
    } catch (err) {
      setCreateError(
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
      setConfirmingFinalize(false);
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
    <div className="space-y-8">
      {errorMessage && (
        <p role="alert" className="note note-error">
          {errorMessage}
        </p>
      )}

      {staleActiveTrip && (
        <section
          aria-label="Compra em aberto de dia anterior"
          className="note note-warn p-4"
        >
          <p>
            Ficou aberta desde {formatDateBR(staleActiveTrip.startedAt)}
          </p>
          <div className="mt-1 flex items-end justify-between gap-3 text-slate-900">
            <div className="min-w-0">
              <p className="title-md">
                {staleActiveTrip.supermarketName || "Compra sem mercado"}
              </p>
              <p className="text-sm">
                {formatItemCount(staleActiveTrip.itemCount)}
              </p>
            </div>
            <Price value={staleActiveTrip.totalAmount} className="text-3xl" />
          </div>
          <div className="mt-4 grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => router.push(`/trips/${staleActiveTrip.id}`)}
              className="btn btn-primary"
            >
              Continuar
            </button>
            <button
              type="button"
              onClick={() => {
                if (staleUnpricedItems.length > 0) setConfirmingFinalize(true);
                else void handleFinalizeStaleTrip(staleActiveTrip.id);
              }}
              disabled={finalizingId === staleActiveTrip.id}
              className="btn btn-outline"
            >
              {finalizingId === staleActiveTrip.id && (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              )}
              Finalizar
            </button>
          </div>
          <button
            type="button"
            onClick={() => setPendingDeleteTrip(staleActiveTrip)}
            className="btn btn-text btn-text-danger -mb-2 -ml-2"
          >
            Apagar
          </button>
        </section>
      )}

      {otherActiveTrips.length > 0 && (
        <section aria-label="Compras em andamento">
          <h2 className="title-md mb-2">Em andamento</h2>
          <ul className="ruled rule-strong -mx-4 border-b border-b-slate-200">
            {otherActiveTrips.map((trip) => {
              const tripLabel = trip.supermarketName || "Compra sem mercado";
              return (
                <li key={trip.id} className="flex items-stretch">
                  <div className="min-w-0 flex-1">
                    <SwipeableItemRow
                      isOpen={openSwipeTripId === trip.id}
                      onOpenChange={(open) =>
                        setOpenSwipeTripId(open ? trip.id : null)
                      }
                      onDelete={() => setPendingDeleteTrip(trip)}
                      onTap={() => router.push(`/trips/${trip.id}`)}
                      itemName={tripLabel}
                    >
                      <div className="flex min-h-20 items-center justify-between gap-3 bg-white py-3 pl-4 active:bg-slate-100">
                        <div className="min-w-0">
                          <p className="truncate text-lg font-semibold">
                            {tripLabel}
                          </p>
                          <p className="meta">
                            {formatItemCount(trip.itemCount)}, desde{" "}
                            {formatDateBR(trip.startedAt)}
                          </p>
                          <p className="mt-0.5 font-semibold text-emerald-700 underline underline-offset-4">
                            Continuar
                          </p>
                        </div>
                        <Price
                          value={trip.totalAmount}
                          className="text-[1.875rem]"
                        />
                      </div>
                    </SwipeableItemRow>
                  </div>
                  <button
                    type="button"
                    onClick={() => setPendingDeleteTrip(trip)}
                    aria-label={`Apagar ${tripLabel}`}
                    className="flex w-14 shrink-0 items-center justify-center text-slate-500 active:bg-slate-100 focus-visible:-outline-offset-4"
                  >
                    <Trash2 className="h-5 w-5" aria-hidden="true" />
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      <form onSubmit={handleCreateTrip} className="space-y-3">
        <div>
          <label htmlFor="supermarket-input" className="title-md mb-2 block">
            Em qual mercado você está?
          </label>
          <input
            id="supermarket-input"
            type="text"
            autoComplete="off"
            value={supermarketName}
            onChange={(e) => setSupermarketName(e.target.value)}
            placeholder="Ex.: Atacadão, Carrefour..."
            className="field"
          />
        </div>

        {recentSupermarkets.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {recentSupermarkets.map((market) => {
              const isSelected =
                supermarketName.trim().toLowerCase() === market.toLowerCase();
              return (
                <button
                  key={market}
                  type="button"
                  aria-pressed={isSelected}
                  onClick={() => setSupermarketName(isSelected ? "" : market)}
                  className="choice"
                >
                  {market}
                </button>
              );
            })}
          </div>
        )}

        {createError && (
          <p role="alert" className="note note-error">
            {createError}
          </p>
        )}

        <button
          type="submit"
          disabled={creating || !household}
          className={`btn min-h-14 w-full text-lg ${
            activeTrips.length > 0 ? "btn-outline" : "btn-primary"
          }`}
        >
          {creating && (
            <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
          )}
          Nova compra
        </button>
        <p className="meta">O mercado é opcional. Dá para informar depois.</p>
      </form>

      <section>
        <div className="flex items-center justify-between gap-3">
          <h2 className="title-md">Compras recentes</h2>
          {completedTrips.length > 0 && (
            <Link href="/dashboard" className="btn btn-text -mr-2">
              Ver gastos
            </Link>
          )}
        </div>

        {completedTrips.length === 0 ? (
          <p className="rule-strong mt-2 pt-3">
            Nenhuma ainda. Quando você finalizar a primeira, ela aparece aqui.
            {isDemoMode && (
              <>
                {" "}
                Para ver o app cheio, carregue os dados de exemplo em{" "}
                <Link
                  href="/household"
                  className="font-semibold text-emerald-700 underline underline-offset-4"
                >
                  Família
                </Link>
                .
              </>
            )}
          </p>
        ) : (
          <ul className="ruled rule-strong">
            {completedTrips.map((trip) => {
              const recStatus = trip.receiptReconciliation?.status;
              return (
                <li key={trip.id}>
                  <Link
                    href={`/trips/${trip.id}`}
                    className="-mx-4 flex min-h-16 items-center justify-between gap-3 px-4 py-2.5 active:bg-slate-100 focus-visible:-outline-offset-4"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-semibold">
                        {trip.supermarketName || "Compra sem mercado"}
                      </p>
                      <p className="meta">
                        {formatDateBR(trip.completedAt ?? trip.startedAt)},{" "}
                        {formatItemCount(trip.itemCount)}
                      </p>
                      {(recStatus === "matched" || recStatus === "applied") && (
                        <p className="text-sm font-semibold text-emerald-700">
                          Nota conferida
                        </p>
                      )}
                      {recStatus === "discrepancies" && (
                        <p className="text-sm font-semibold text-amber-600">
                          Divergência na nota
                        </p>
                      )}
                    </div>
                    <Price value={trip.totalAmount} className="text-2xl" />
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {confirmingFinalize && staleActiveTrip && staleUnpricedItems.length > 0 && (
        <Sheet
          titleId="finalize-unpriced-title"
          title={
            staleUnpricedItems.length === 1
              ? "Falta o preço de 1 item"
              : `Falta o preço de ${staleUnpricedItems.length} itens`
          }
          description={`${
            staleUnpricedItems.length === 1 ? "Ele fica" : "Eles ficam"
          } fora do total da compra.`}
          dismissible={!finalizingId}
          onClose={() => setConfirmingFinalize(false)}
          footer={
            <div className="flex flex-col gap-2">
              <button
                type="button"
                disabled={Boolean(finalizingId)}
                onClick={() => router.push(`/trips/${staleActiveTrip.id}`)}
                className="btn btn-primary"
              >
                Abrir e completar preços
              </button>
              <button
                type="button"
                disabled={Boolean(finalizingId)}
                onClick={() =>
                  void handleFinalizeStaleTrip(staleActiveTrip.id)
                }
                className="btn btn-text"
              >
                {finalizingId === staleActiveTrip.id && (
                  <Loader2
                    className="h-4 w-4 animate-spin"
                    aria-hidden="true"
                  />
                )}
                Finalizar mesmo assim
              </button>
            </div>
          }
        >
          <ul className="ruled">
            {staleUnpricedItems.map((item) => (
              <li key={item.id} className="py-2.5 font-semibold">
                {item.name}
              </li>
            ))}
          </ul>
        </Sheet>
      )}

      {pendingDeleteTrip && (
        <Sheet
          titleId="delete-trip-title"
          title="Excluir compra em andamento?"
          dismissible={!deletingTripId}
          onClose={() => setPendingDeleteTrip(null)}
          footer={
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={Boolean(deletingTripId)}
                onClick={() => setPendingDeleteTrip(null)}
                className="btn btn-outline"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={Boolean(deletingTripId)}
                onClick={() => void handleConfirmDeleteTrip()}
                className="btn btn-danger"
              >
                {deletingTripId === pendingDeleteTrip.id && (
                  <Loader2
                    className="h-4 w-4 animate-spin"
                    aria-hidden="true"
                  />
                )}
                Excluir compra
              </button>
            </div>
          }
        >
          <p>
            <strong>
              {pendingDeleteTrip.supermarketName || "Compra sem mercado"}
            </strong>
            , com {formatItemCount(pendingDeleteTrip.itemCount)}, será apagada
            para todo o grupo. Não dá para desfazer.
          </p>
        </Sheet>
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
