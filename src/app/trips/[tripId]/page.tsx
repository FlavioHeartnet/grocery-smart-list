"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  AlertTriangle,
  ArrowLeft,
  Calendar,
  Check,
  CheckCircle2,
  Cloud,
  HardDrive,
  Keyboard,
  Loader2,
  Mic,
  Pencil,
  ReceiptText,
  Send,
  Square,
  Store,
  Undo2,
  WifiOff,
} from "lucide-react";
import { AuthScreen } from "@/components/auth/AuthScreen";
import { ItemEditorSheet } from "@/components/trip/ItemEditorSheet";
import {
  ManualAddSheet,
  type ManualItemFormValues,
} from "@/components/trip/ManualAddSheet";
import { ReceiptReconciliationSheet } from "@/components/trip/ReceiptReconciliationSheet";
import { SwipeableItemRow } from "@/components/trip/SwipeableItemRow";
import { useApp } from "@/context/AppContext";
import { useVoiceCapture } from "@/hooks/useVoiceCapture";
import { formatBRL, formatDateBR } from "@/lib/normalization";
import type { UpdateItemInput } from "@/lib/repository/types";
import type { ParsedVoiceItem, ShoppingItem } from "@/types/grocery";

function formatQuantity(qty: number): string {
  if (!Number.isFinite(qty)) return "1";
  return Number.isInteger(qty)
    ? String(qty)
    : qty.toLocaleString("pt-BR", { maximumFractionDigits: 3 });
}

function formatItemCount(count: number): string {
  return count === 1 ? "1 item" : `${count} itens`;
}

function formatUnitPriceLabel(item: ShoppingItem): string | null {
  if (item.totalPrice <= 0) return null;
  if (
    (item.unit === "g" || item.unit === "ml") &&
    item.normalizedUnitPrice > 0
  ) {
    return `${formatBRL(item.normalizedUnitPrice)}/${item.normalizedUnit}`;
  }
  const unitDisplay = item.unit === "l" ? "L" : item.unit;
  const price = item.unitPrice > 0 ? item.unitPrice : item.normalizedUnitPrice;
  if (price <= 0) return null;
  return `${formatBRL(price)}/${unitDisplay}`;
}

export default function TripDetailPage() {
  const params = useParams<{ tripId: string }>();
  const tripId = typeof params?.tripId === "string" ? params.tripId : "";

  const {
    user,
    household,
    trips,
    products,
    repository,
    isOnline,
    isDemoMode,
    isLoading,
  } = useApp();

  const [items, setItems] = useState<ShoppingItem[]>([]);
  const [itemsLoaded, setItemsLoaded] = useState(false);

  const [manualOpen, setManualOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<ShoppingItem | null>(null);
  const [showReceiptSheet, setShowReceiptSheet] = useState(false);
  const [lastAddedItemId, setLastAddedItemId] = useState<string | null>(null);
  const [openSwipeItemId, setOpenSwipeItemId] = useState<string | null>(null);

  const [undoBanner, setUndoBanner] = useState<
    | {
        kind: "added";
        itemId: string;
        name: string;
        totalPrice: number;
      }
    | {
        kind: "deleted";
        item: ShoppingItem;
      }
    | null
  >(null);
  const undoTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [editingMarket, setEditingMarket] = useState(false);
  const [marketDraft, setMarketDraft] = useState("");
  const [completing, setCompleting] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const [showQuickVoiceText, setShowQuickVoiceText] = useState(false);
  const [quickVoiceDraft, setQuickVoiceDraft] = useState("");

  const trip = useMemo(
    () => trips.find((t) => t.id === tripId) ?? null,
    [trips, tripId]
  );

  useEffect(() => {
    if (!household?.id || !tripId) {
      return;
    }
    setItemsLoaded(false);
    const unsubscribe = repository.subscribeTripItems(
      household.id,
      tripId,
      (nextItems) => {
        setItems(nextItems);
        setItemsLoaded(true);
      },
      (err) => {
        console.error("Failed to subscribe to trip items:", err);
        setActionError(
          "Não foi possível sincronizar os itens desta compra. Verifique sua conexão ou permissões."
        );
        setItemsLoaded(true);
      }
    );
    return () => unsubscribe();
  }, [household?.id, repository, tripId]);

  useEffect(() => {
    return () => {
      if (undoTimerRef.current) {
        clearTimeout(undoTimerRef.current);
      }
    };
  }, []);

  const scheduleUndoClear = useCallback(() => {
    if (undoTimerRef.current) {
      clearTimeout(undoTimerRef.current);
    }
    undoTimerRef.current = setTimeout(() => {
      setUndoBanner(null);
      undoTimerRef.current = null;
    }, 6500);
  }, []);

  const showUndoForItem = useCallback(
    (created: ShoppingItem) => {
      setUndoBanner({
        kind: "added",
        itemId: created.id,
        name: created.name,
        totalPrice: created.totalPrice,
      });
      scheduleUndoClear();
    },
    [scheduleUndoClear]
  );

  const showUndoForDeletedItem = useCallback(
    (deleted: ShoppingItem) => {
      setUndoBanner({
        kind: "deleted",
        item: deleted,
      });
      scheduleUndoClear();
    },
    [scheduleUndoClear]
  );

  const existingProductsForVoice = useMemo(
    () =>
      products.map((p) => ({
        canonicalKey: p.canonicalKey,
        canonicalName: p.canonicalName,
      })),
    [products]
  );

  const handleVoiceItemParsed = useCallback(
    async (parsed: ParsedVoiceItem) => {
      if (!household || !user || !tripId) return;
      setActionError(null);
      const created = await repository.addItem(household.id, tripId, {
        name: parsed.name,
        canonicalKey: parsed.canonicalKey,
        canonicalName: parsed.canonicalName,
        ...(parsed.brand ? { brand: parsed.brand } : {}),
        quantity: parsed.quantity,
        unit: parsed.unit,
        unitPrice: parsed.unitPrice,
        totalPrice: parsed.totalPrice,
        normalizedUnitPrice: parsed.normalizedUnitPrice,
        normalizedUnit: parsed.normalizedUnit,
        inputMethod: "voice",
        ...(parsed.rawTranscript
          ? { rawTranscript: parsed.rawTranscript }
          : {}),
        createdBy: user.uid,
      });
      setLastAddedItemId(created.id);
      showUndoForItem(created);
    },
    [household, repository, showUndoForItem, tripId, user]
  );

  const voice = useVoiceCapture({
    existingProducts: existingProductsForVoice,
    isOnline,
    onItemParsed: handleVoiceItemParsed,
  });

  useEffect(() => {
    if (voice.status === "error") {
      setShowQuickVoiceText(true);
    }
  }, [voice.status]);

  const runningTotal = useMemo(() => {
    if (items.length > 0) {
      return (
        Math.round(
          items.reduce((sum, item) => sum + (item.totalPrice || 0), 0) * 100
        ) / 100
      );
    }
    return trip?.totalAmount ?? 0;
  }, [items, trip?.totalAmount]);

  const sortedItems = useMemo(() => {
    return [...items].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }, [items]);

  const handleManualSubmit = async (values: ManualItemFormValues) => {
    if (!household || !user || !tripId) return;
    setActionError(null);
    const created = await repository.addItem(household.id, tripId, {
      name: values.name,
      canonicalKey: values.canonicalKey,
      canonicalName: values.canonicalName,
      ...(values.brand ? { brand: values.brand } : {}),
      quantity: values.quantity,
      unit: values.unit,
      unitPrice: values.unitPrice,
      totalPrice: values.totalPrice,
      inputMethod: "manual",
      createdBy: user.uid,
    });
    setLastAddedItemId(created.id);
  };

  const handleSaveEditedItem = async (
    itemId: string,
    updates: UpdateItemInput
  ) => {
    if (!household || !tripId) return;
    setActionError(null);
    await repository.updateItem(household.id, tripId, itemId, updates);
  };

  const handleDeleteItem = async (itemId: string) => {
    if (!household || !tripId) return;
    setActionError(null);
    await repository.deleteItem(household.id, tripId, itemId);
    if (undoBanner?.kind === "added" && undoBanner.itemId === itemId) {
      setUndoBanner(null);
    }
    if (openSwipeItemId === itemId) {
      setOpenSwipeItemId(null);
    }
  };

  const handleSwipeDeleteItem = async (item: ShoppingItem) => {
    if (!household || !tripId) return;
    setActionError(null);
    setOpenSwipeItemId(null);
    try {
      await repository.deleteItem(household.id, tripId, item.id);
      showUndoForDeletedItem(item);
    } catch (err) {
      setActionError(
        err instanceof Error
          ? err.message
          : "Não foi possível remover o item."
      );
    }
  };

  const handleUndoBannerAction = async () => {
    if (!undoBanner || !household || !tripId || !user) return;
    const banner = undoBanner;
    setUndoBanner(null);
    if (undoTimerRef.current) {
      clearTimeout(undoTimerRef.current);
      undoTimerRef.current = null;
    }
    try {
      if (banner.kind === "added") {
        await repository.deleteItem(household.id, tripId, banner.itemId);
      } else {
        const restored = await repository.addItem(household.id, tripId, {
          name: banner.item.name,
          canonicalKey: banner.item.canonicalKey,
          canonicalName: banner.item.canonicalName,
          ...(banner.item.brand ? { brand: banner.item.brand } : {}),
          quantity: banner.item.quantity,
          unit: banner.item.unit,
          unitPrice: banner.item.unitPrice,
          totalPrice: banner.item.totalPrice,
          inputMethod: banner.item.inputMethod,
          ...(banner.item.rawTranscript
            ? { rawTranscript: banner.item.rawTranscript }
            : {}),
          createdBy: user.uid,
        });
        setLastAddedItemId(restored.id);
      }
    } catch (err) {
      setActionError(
        err instanceof Error
          ? err.message
          : "Não foi possível desfazer a ação."
      );
    }
  };

  const handleStartEditMarket = () => {
    setMarketDraft(trip?.supermarketName ?? "");
    setEditingMarket(true);
  };

  const handleSaveMarket = async () => {
    setEditingMarket(false);
    if (!household || !trip) return;
    const trimmed = marketDraft.trim();
    if (trimmed === (trip.supermarketName ?? "")) return;
    try {
      await repository.updateTrip(household.id, trip.id, {
        supermarketName: trimmed,
      });
    } catch (err) {
      setActionError(
        err instanceof Error
          ? err.message
          : "Não foi possível atualizar o supermercado."
      );
    }
  };

  const handleCompleteTrip = async () => {
    if (!household || !trip || completing) return;
    setCompleting(true);
    setActionError(null);
    try {
      await repository.completeTrip(household.id, trip.id);
    } catch (err) {
      setActionError(
        err instanceof Error
          ? err.message
          : "Não foi possível finalizar a compra."
      );
    } finally {
      setCompleting(false);
    }
  };

  const handleQuickVoiceSubmit = async (
    e: React.FormEvent<HTMLFormElement>
  ) => {
    e.preventDefault();
    const phrase = quickVoiceDraft.trim();
    if (!phrase || voice.status === "processing") return;
    setQuickVoiceDraft("");
    await voice.parseTranscript(phrase);
  };

  if (isLoading) {
    return (
      <div className="min-h-[100dvh] bg-slate-50 flex flex-col items-center justify-center gap-3 px-4">
        <Loader2
          className="h-8 w-8 animate-spin text-emerald-600"
          aria-hidden="true"
        />
        <p className="text-sm font-medium text-slate-600">
          Carregando lista de compras...
        </p>
      </div>
    );
  }

  if (!user) {
    return <AuthScreen />;
  }

  if (!trip) {
    return (
      <div className="min-h-[100dvh] bg-slate-50 px-4 py-8">
        <div className="mx-auto max-w-lg rounded-2xl border border-slate-200 bg-white p-6 text-center space-y-4 shadow-xs">
          <p className="text-base font-bold text-slate-900">
            Compra não encontrada
          </p>
          <p className="text-sm text-slate-500">
            Esta lista pode ter sido removida ou pertence a outro grupo
            familiar.
          </p>
          <Link
            href="/"
            className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-emerald-600 px-5 text-sm font-semibold text-white hover:bg-emerald-700"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            Voltar para compras
          </Link>
        </div>
      </div>
    );
  }

  const isCompleted = trip.status === "completed";

  return (
    <div className="min-h-[100dvh] bg-slate-50 text-slate-900">
      {/* Sticky Top Summary Header */}
      <header className="sticky top-0 z-30 border-b border-slate-200/90 bg-white/95 backdrop-blur supports-[backdrop-filter]:bg-white/90">
        <div className="mx-auto max-w-lg px-4 py-3 space-y-2.5">
          {/* Top bar: Back + Supermarket + Status */}
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 flex-1 items-center gap-2">
              <Link
                href="/"
                aria-label="Voltar para compras"
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-slate-700 transition hover:bg-slate-100"
              >
                <ArrowLeft className="h-5 w-5" aria-hidden="true" />
              </Link>

              <div className="min-w-0 flex-1">
                {editingMarket ? (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      void handleSaveMarket();
                    }}
                    className="flex items-center gap-1.5"
                  >
                    <input
                      type="text"
                      autoFocus
                      aria-label="Nome do supermercado"
                      value={marketDraft}
                      onChange={(e) => setMarketDraft(e.target.value)}
                      onBlur={() => void handleSaveMarket()}
                      placeholder="Nome do supermercado"
                      className="min-h-9 w-full rounded-lg border border-emerald-500 bg-white px-2.5 text-base font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
                    />
                    <button
                      type="submit"
                      aria-label="Salvar supermercado"
                      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-emerald-600 text-white"
                    >
                      <Check className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </form>
                ) : (
                  <button
                    type="button"
                    onClick={handleStartEditMarket}
                    className="group flex max-w-full items-center gap-1.5 text-left"
                    title="Toque para editar o supermercado"
                  >
                    <Store
                      className="h-4 w-4 shrink-0 text-emerald-600"
                      aria-hidden="true"
                    />
                    <span className="truncate text-base font-bold text-slate-900 group-hover:text-emerald-700">
                      {trip.supermarketName || "Supermercado"}
                    </span>
                    <Pencil
                      className="h-3.5 w-3.5 shrink-0 text-slate-400 group-hover:text-emerald-600"
                      aria-hidden="true"
                    />
                  </button>
                )}

                <p className="flex items-center gap-1.5 text-xs text-slate-500">
                  <Calendar className="h-3 w-3" aria-hidden="true" />
                  <span>{formatDateBR(trip.startedAt)}</span>
                  <span>•</span>
                  <span>{formatItemCount(items.length)}</span>
                </p>
              </div>
            </div>

            <div className="shrink-0">
              {!isOnline ? (
                <span className="inline-flex items-center gap-1 rounded-full border border-amber-300 bg-amber-50 px-2.5 py-1 text-[11px] font-semibold text-amber-800">
                  <WifiOff className="h-3 w-3" aria-hidden="true" />
                  Offline
                </span>
              ) : isDemoMode ? (
                <span className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-100 px-2.5 py-1 text-[11px] font-semibold text-slate-600">
                  <HardDrive
                    className="h-3 w-3 text-emerald-600"
                    aria-hidden="true"
                  />
                  Salvo local
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-700">
                  <Cloud className="h-3 w-3" aria-hidden="true" />
                  Salvo
                </span>
              )}
            </div>
          </div>

          {/* Running Total + Finalize button */}
          <div className="flex items-center justify-between gap-3 rounded-2xl bg-slate-900 px-4 py-3 text-white shadow-xs">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-300">
                Total parcial
              </p>
              <p className="text-2xl font-extrabold tracking-tight tabular-nums">
                {formatBRL(runningTotal)}
              </p>
            </div>

            {!isCompleted ? (
              <button
                type="button"
                onClick={() => void handleCompleteTrip()}
                disabled={completing}
                className="flex min-h-11 items-center justify-center gap-1.5 rounded-xl bg-emerald-500 px-3.5 text-sm font-bold text-white shadow-xs transition hover:bg-emerald-400 active:scale-[0.98] disabled:opacity-60"
              >
                {completing ? (
                  <Loader2
                    className="h-4 w-4 animate-spin"
                    aria-hidden="true"
                  />
                ) : (
                  <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                )}
                Finalizar compra
              </button>
            ) : (
              <span className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500/20 px-3 py-1.5 text-xs font-bold text-emerald-300">
                <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                Finalizada
              </span>
            )}
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto max-w-lg px-4 pt-4 pb-44 space-y-4">
        {/* Completed Banner */}
        {isCompleted && (
          <section className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4 space-y-1">
            <div className="flex items-center gap-2 text-emerald-900">
              <CheckCircle2
                className="h-5 w-5 text-emerald-600"
                aria-hidden="true"
              />
              <h2 className="text-sm font-bold">Compra finalizada</h2>
            </div>
            <p className="text-xs text-emerald-800/90">
              {trip.completedAt
                ? `Finalizada em ${formatDateBR(trip.completedAt)} • `
                : ""}
              {formatItemCount(items.length)} • Total{" "}
              <span className="font-bold">{formatBRL(runningTotal)}</span>.
              Você ainda pode tocar em qualquer item para corrigir valores — os
              gráficos serão atualizados automaticamente.
            </p>
          </section>
        )}

        {/* Receipt Reconciliation Status Banner or Conferir nota CTA */}
        {trip.receiptReconciliation ? (
          (() => {
            const rec = trip.receiptReconciliation;
            const isOk =
              rec.status === "matched" || rec.status === "applied";
            const statusLabel =
              rec.status === "applied"
                ? "Ajustes aplicados"
                : rec.status === "matched"
                  ? "Nota conferida"
                  : "Divergências na nota";
            const deltaVal = rec.delta ?? 0;
            const deltaLabel =
              Math.abs(deltaVal) <= 0.05
                ? formatBRL(0)
                : `${deltaVal > 0 ? "+" : "-"}${formatBRL(Math.abs(deltaVal))}`;

            return (
              <section
                aria-label="Status da conferência da nota fiscal"
                className={`rounded-2xl border p-3.5 shadow-2xs space-y-2.5 ${
                  isOk
                    ? "border-emerald-200 bg-emerald-50/70"
                    : "border-amber-300 bg-amber-50/80"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2">
                    {isOk ? (
                      <CheckCircle2
                        className="h-4 w-4 shrink-0 text-emerald-600"
                        aria-hidden="true"
                      />
                    ) : (
                      <AlertTriangle
                        className="h-4 w-4 shrink-0 text-amber-600"
                        aria-hidden="true"
                      />
                    )}
                    <span
                      className={`truncate text-sm font-bold ${
                        isOk ? "text-emerald-900" : "text-amber-950"
                      }`}
                    >
                      {statusLabel}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowReceiptSheet(true)}
                    className={`inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-xl border px-3 text-xs font-bold transition active:scale-[0.98] ${
                      isOk
                        ? "border-emerald-300 bg-white text-emerald-800 hover:bg-emerald-50"
                        : "border-amber-300 bg-white text-amber-900 hover:bg-amber-100/60"
                    }`}
                  >
                    <ReceiptText className="h-3.5 w-3.5" aria-hidden="true" />
                    Reavaliar nota
                  </button>
                </div>

                <p
                  className={`text-xs font-medium tabular-nums ${
                    isOk ? "text-emerald-800/90" : "text-amber-900/90"
                  }`}
                >
                  Nota: {formatBRL(rec.receiptTotal ?? 0)} · Lista:{" "}
                  {formatBRL(rec.listTotal ?? 0)} · Dif: {deltaLabel}
                </p>
              </section>
            );
          })()
        ) : isCompleted ? (
          <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs space-y-3">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
                <ReceiptText className="h-5 w-5" aria-hidden="true" />
              </div>
              <div className="min-w-0 flex-1 space-y-0.5">
                <h3 className="text-sm font-bold text-slate-900">
                  Conferir com Nota Fiscal
                </h3>
                <p className="text-xs leading-relaxed text-slate-500">
                  Fotografe a nota do supermercado para comparar itens, preços e
                  total pago automaticamente.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setShowReceiptSheet(true)}
              className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 text-sm font-bold text-white shadow-xs transition hover:bg-emerald-700 active:scale-[0.99]"
            >
              <ReceiptText className="h-4 w-4" aria-hidden="true" />
              Conferir nota
            </button>
          </section>
        ) : items.length > 0 ? (
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => setShowReceiptSheet(true)}
              className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 text-xs font-bold text-slate-700 shadow-2xs transition hover:border-emerald-300 hover:bg-emerald-50 hover:text-emerald-800 active:scale-[0.98]"
            >
              <ReceiptText
                className="h-4 w-4 text-emerald-600"
                aria-hidden="true"
              />
              Conferir nota
            </button>
          </div>
        ) : null}

        {actionError && (
          <div
            role="alert"
            className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm font-medium text-rose-700"
          >
            {actionError}
          </div>
        )}

        {voice.errorMessage && (
          <div
            role="alert"
            className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs font-medium text-amber-900"
          >
            {voice.errorMessage}
          </div>
        )}

        {/* Live Item Table */}
        <section aria-label="Itens da compra" className="space-y-2">
          {!itemsLoaded && sortedItems.length === 0 ? (
            <div className="flex items-center justify-center py-12">
              <Loader2
                className="h-6 w-6 animate-spin text-emerald-600"
                aria-hidden="true"
              />
            </div>
          ) : sortedItems.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-white/80 p-8 text-center space-y-2">
              <p className="text-base font-bold text-slate-800">
                Sua lista está vazia
              </p>
              <p className="text-sm text-slate-500">
                Toque em <span className="font-semibold text-emerald-700">Falar</span>{" "}
                para ditar itens direto na lista (ex.:{" "}
                <em>&ldquo;2 leites condensados Moça 6 e 50 cada&rdquo;</em>) ou
                use <span className="font-semibold text-slate-700">+ Manual</span>.
              </p>
            </div>
          ) : (
            <ul className="divide-y divide-slate-100 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xs">
              {sortedItems.map((item) => {
                const isNewest = item.id === lastAddedItemId;
                const unitPriceLabel = formatUnitPriceLabel(item);
                const missingPrice = item.totalPrice <= 0;

                return (
                  <li key={item.id}>
                    <SwipeableItemRow
                      isOpen={openSwipeItemId === item.id}
                      onOpenChange={(open) =>
                        setOpenSwipeItemId(open ? item.id : null)
                      }
                      onDelete={() => void handleSwipeDeleteItem(item)}
                      onTap={() => setEditingItem(item)}
                      itemName={item.name}
                    >
                      <div
                        className={`flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left transition active:bg-slate-100 ${
                          isNewest
                            ? "bg-emerald-50 hover:bg-emerald-100"
                            : "bg-white hover:bg-slate-50"
                        }`}
                      >
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex items-center gap-1.5">
                            <span className="truncate text-sm font-bold text-slate-900">
                              {item.name}
                            </span>
                            {item.inputMethod === "voice" ? (
                              <Mic
                                className="h-3.5 w-3.5 shrink-0 text-emerald-600"
                                aria-label="Adicionado por voz"
                              />
                            ) : (
                              <Pencil
                                className="h-3 w-3 shrink-0 text-slate-400"
                                aria-label="Adicionado manualmente"
                              />
                            )}
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
                            <span className="rounded-md bg-slate-100 px-1.5 py-0.5 font-semibold text-slate-700">
                              {formatQuantity(item.quantity)}{" "}
                              {item.unit === "l" ? "L" : item.unit}
                            </span>
                            {item.brand && (
                              <span className="truncate rounded-md bg-slate-100 px-1.5 py-0.5 font-medium text-slate-600">
                                {item.brand}
                              </span>
                            )}
                            {unitPriceLabel && (
                              <span className="tabular-nums text-slate-500">
                                {unitPriceLabel}
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="shrink-0 text-right">
                          {missingPrice ? (
                            <span className="inline-flex items-center rounded-full border border-amber-300 bg-amber-50 px-2.5 py-1 text-xs font-bold text-amber-800">
                              Definir preço
                            </span>
                          ) : (
                            <span className="text-base font-extrabold tabular-nums text-slate-900">
                              {formatBRL(item.totalPrice)}
                            </span>
                          )}
                        </div>
                      </div>
                    </SwipeableItemRow>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </main>

      {/* Transient Undo Snackbar for Voice Direct-Add & Swipe Delete */}
      {undoBanner && (
        <div
          role="status"
          aria-live="polite"
          className={`fixed inset-x-0 z-40 mx-auto max-w-lg px-4 ${
            showQuickVoiceText || voice.status === "listening"
              ? "bottom-36"
              : "bottom-24"
          }`}
        >
          <div className="flex items-center justify-between gap-3 rounded-2xl bg-slate-900 px-4 py-3 text-white shadow-lg">
            {undoBanner.kind === "added" ? (
              <p className="min-w-0 truncate text-sm font-medium">
                Adicionado:{" "}
                <span className="font-bold">{undoBanner.name}</span>{" "}
                <span className="text-emerald-300">
                  (
                  {undoBanner.totalPrice > 0
                    ? formatBRL(undoBanner.totalPrice)
                    : "sem preço"}
                  )
                </span>
              </p>
            ) : (
              <p className="min-w-0 truncate text-sm font-medium">
                Removido:{" "}
                <span className="font-bold">{undoBanner.item.name}</span>
              </p>
            )}
            <button
              type="button"
              onClick={() => void handleUndoBannerAction()}
              className="inline-flex min-h-9 shrink-0 items-center gap-1 rounded-xl bg-amber-400 px-3 text-xs font-extrabold text-slate-950 transition hover:bg-amber-300 active:scale-95"
            >
              <Undo2 className="h-3.5 w-3.5" aria-hidden="true" />
              Desfazer
            </button>
          </div>
        </div>
      )}

      {/* Thumb-Reachable Bottom Dock */}
      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-slate-200 bg-white/95 backdrop-blur supports-[backdrop-filter]:bg-white/90 pb-[env(safe-area-inset-bottom)]">
        <div className="mx-auto max-w-lg px-4 py-3 space-y-2.5">
          {voice.status === "listening" && (
            <div
              role="status"
              aria-live="polite"
              className="flex items-center justify-between gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-900"
            >
              <span className="flex items-center gap-2 truncate">
                <span
                  className={`h-2 w-2 shrink-0 rounded-full ${
                    voice.isSpeechDetected
                      ? "bg-emerald-500 animate-ping"
                      : "bg-rose-500 animate-pulse"
                  }`}
                />
                {voice.isSpeechDetected
                  ? "Ouvindo sua fala..."
                  : "Microfone aberto · dê uma pausa para enviar cada item"}
              </span>
              {voice.pendingCount > 0 && (
                <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-white px-2 py-0.5 text-[11px] font-bold text-emerald-700 shadow-2xs">
                  <Loader2
                    className="h-3 w-3 animate-spin"
                    aria-hidden="true"
                  />
                  +{voice.pendingCount}
                </span>
              )}
            </div>
          )}

          {showQuickVoiceText && (
            <form
              onSubmit={handleQuickVoiceSubmit}
              className="flex items-center gap-2"
            >
              <input
                type="text"
                aria-label="Frase por voz"
                value={quickVoiceDraft}
                onChange={(e) => setQuickVoiceDraft(e.target.value)}
                placeholder='Ex.: "2 leites condensados Moça 6 e 50 cada"'
                className="min-h-11 flex-1 rounded-xl border border-slate-300 bg-slate-50 px-3 text-base text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
              />
              <button
                type="submit"
                aria-label="Enviar frase"
                disabled={voice.status === "processing" || !quickVoiceDraft.trim()}
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-emerald-600 text-white shadow-xs transition hover:bg-emerald-700 disabled:opacity-50"
              >
                {voice.status === "processing" ? (
                  <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
                ) : (
                  <Send className="h-5 w-5" aria-hidden="true" />
                )}
              </button>
            </form>
          )}

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => setManualOpen(true)}
              className="flex min-h-13 shrink-0 items-center justify-center rounded-2xl border border-slate-300 bg-white px-4 text-sm font-bold text-slate-800 shadow-2xs transition hover:bg-slate-50 active:scale-[0.98]"
            >
              + Manual
            </button>

            <button
              type="button"
              onClick={voice.toggleVoice}
              disabled={voice.status === "processing"}
              className={`flex min-h-13 flex-1 items-center justify-center gap-2 rounded-2xl px-4 text-base font-extrabold text-white shadow-md transition active:scale-[0.98] disabled:opacity-70 ${
                voice.status === "listening"
                  ? "bg-rose-600 shadow-rose-600/30 hover:bg-rose-700"
                  : "bg-emerald-600 shadow-emerald-600/25 hover:bg-emerald-700"
              }`}
            >
              {voice.status === "listening" ? (
                <>
                  <span className="h-2.5 w-2.5 animate-ping rounded-full bg-white" />
                  <Square className="h-4 w-4 fill-current" aria-hidden="true" />
                  <span>Parar microfone</span>
                </>
              ) : voice.status === "processing" ? (
                <>
                  <Loader2
                    className="h-5 w-5 animate-spin"
                    aria-hidden="true"
                  />
                  <span>Processando...</span>
                </>
              ) : (
                <>
                  <Mic className="h-5 w-5" aria-hidden="true" />
                  <span>Falar</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => setShowQuickVoiceText((prev) => !prev)}
              aria-label="Digitar frase de voz"
              aria-expanded={showQuickVoiceText}
              title="Digitar frase natural (ex.: 2 leites 6 e 50 cada)"
              className={`flex h-13 w-13 shrink-0 items-center justify-center rounded-2xl border transition active:scale-[0.98] ${
                showQuickVoiceText
                  ? "border-emerald-600 bg-emerald-50 text-emerald-700"
                  : "border-slate-300 bg-white text-slate-600 hover:bg-slate-50"
              }`}
            >
              <Keyboard className="h-5 w-5" aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>

      {/* Modals */}
      <ManualAddSheet
        open={manualOpen}
        products={products}
        onClose={() => setManualOpen(false)}
        onSubmit={handleManualSubmit}
      />

      <ItemEditorSheet
        item={editingItem}
        products={products}
        onClose={() => setEditingItem(null)}
        onSave={handleSaveEditedItem}
        onDelete={handleDeleteItem}
      />

      {household && (
        <ReceiptReconciliationSheet
          isOpen={showReceiptSheet}
          onClose={() => setShowReceiptSheet(false)}
          trip={trip}
          items={items}
          products={products}
          isOnline={isOnline}
          userId={user.uid}
          householdId={household.id}
          repository={repository}
        />
      )}
    </div>
  );
}
