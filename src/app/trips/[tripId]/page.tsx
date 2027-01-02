"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  ArrowLeft,
  Check,
  Loader2,
  MessageSquareText,
  Mic,
  Pencil,
  ReceiptText,
  Square,
} from "lucide-react";
import { AuthScreen } from "@/components/auth/AuthScreen";
import { ItemEditorSheet } from "@/components/trip/ItemEditorSheet";
import {
  ManualAddSheet,
  type ManualItemFormValues,
} from "@/components/trip/ManualAddSheet";
import { ReceiptReconciliationSheet } from "@/components/trip/ReceiptReconciliationSheet";
import { SwipeableItemRow } from "@/components/trip/SwipeableItemRow";
import { ProductTile } from "@/components/ui/ProductTile";
import { Price } from "@/components/ui/Price";
import { Sheet } from "@/components/ui/Sheet";
import { useApp } from "@/context/AppContext";
import { useVoiceCapture } from "@/hooks/useVoiceCapture";
import {
  comparePriceWithHistory,
  formatItemCount,
  formatPricePerUnit,
  formatQuantity,
  formatUnit,
} from "@/lib/format";
import { formatBRL, formatDateBR } from "@/lib/normalization";
import type { UpdateItemInput } from "@/lib/repository/types";
import type {
  ParsedVoiceItem,
  ReceiptReconciliation,
  ShoppingItem,
} from "@/types/grocery";

/** Differences smaller than this are noise in the aisle, so the row stays quiet. */
const MIN_PRICE_CHANGE_PERCENT = 5;

function formatUnitPriceLabel(item: ShoppingItem): string | null {
  if (item.totalPrice <= 0) return null;
  if (
    (item.unit === "g" || item.unit === "ml") &&
    item.normalizedUnitPrice > 0
  ) {
    return formatPricePerUnit(item.normalizedUnitPrice, item.normalizedUnit);
  }
  const price = item.unitPrice > 0 ? item.unitPrice : item.normalizedUnitPrice;
  return price > 0 ? `${formatBRL(price)}/${formatUnit(item.unit)}` : null;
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
  const [confirmingComplete, setConfirmingComplete] = useState(false);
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

  const unpricedItems = useMemo(
    () => sortedItems.filter((item) => !(item.totalPrice > 0)),
    [sortedItems]
  );

  const productsByKey = useMemo(
    () => new Map(products.map((product) => [product.canonicalKey, product])),
    [products]
  );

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

  /** Removals by swipe or from the editor; both can be undone. */
  const handleDeleteItem = async (item: ShoppingItem) => {
    if (!household || !tripId) return;
    setActionError(null);
    setOpenSwipeItemId(null);
    await repository.deleteItem(household.id, tripId, item.id);
    showUndoForDeletedItem(item);
  };

  const handleSwipeDeleteItem = async (item: ShoppingItem) => {
    try {
      await handleDeleteItem(item);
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
      setConfirmingComplete(false);
    }
  };

  // Someone else in the household may price the items or finish the trip meanwhile.
  const canWarnUnpriced = trip?.status === "active" && unpricedItems.length > 0;
  useEffect(() => {
    if (!canWarnUnpriced) setConfirmingComplete(false);
  }, [canWarnUnpriced]);

  const handleFinalizeClick = () => {
    if (unpricedItems.length > 0) {
      setConfirmingComplete(true);
    } else {
      void handleCompleteTrip();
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
      <div className="flex min-h-[100dvh] items-center justify-center gap-3 px-4">
        <Loader2 className="h-6 w-6 animate-spin" aria-hidden="true" />
        <p>Abrindo a compra...</p>
      </div>
    );
  }

  if (!user) {
    return <AuthScreen />;
  }

  if (!trip) {
    return (
      <div className="mx-auto max-w-lg space-y-4 px-4 py-10">
        <h1 className="title-lg">Compra não encontrada</h1>
        <p>
          Esta lista pode ter sido removida ou pertence a outro grupo familiar.
        </p>
        <Link href="/" className="btn btn-primary">
          Voltar para compras
        </Link>
      </div>
    );
  }

  const isCompleted = trip.status === "completed";
  const reconciliation = trip.receiptReconciliation;
  const connectionNote = !isOnline
    ? isDemoMode
      ? "Sem internet. Tudo continua salvo neste celular."
      : "Sem internet. Fica salvo no celular e sincroniza quando o sinal voltar."
    : null;

  return (
    <div className="flex min-h-[100dvh] flex-col">
      <header className="hero sticky top-0 z-30">
        <div className="mx-auto max-w-lg px-5 pt-[calc(0.25rem+env(safe-area-inset-top))] pb-4">
          <div className="-ml-3 flex items-center">
            <Link href="/" aria-label="Voltar para compras" className="icon-btn">
              <ArrowLeft className="h-6 w-6" aria-hidden="true" />
            </Link>

            <div className="min-w-0 flex-1">
              {editingMarket ? (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void handleSaveMarket();
                  }}
                  className="flex items-center gap-2"
                >
                  <input
                    type="text"
                    autoFocus
                    aria-label="Nome do supermercado"
                    value={marketDraft}
                    onChange={(e) => setMarketDraft(e.target.value)}
                    onBlur={() => void handleSaveMarket()}
                    placeholder="Nome do supermercado"
                    className="field"
                  />
                  <button
                    type="submit"
                    aria-label="Salvar supermercado"
                    className="btn btn-dark w-12 shrink-0 px-0"
                  >
                    <Check className="h-5 w-5" aria-hidden="true" />
                  </button>
                </form>
              ) : (
                <button
                  type="button"
                  onClick={handleStartEditMarket}
                  className="flex min-h-12 max-w-full items-center gap-2 text-left"
                  title="Toque para editar o supermercado"
                >
                  <span className="title-md truncate">
                    {trip.supermarketName || "Informar supermercado"}
                  </span>
                  <Pencil
                    className="h-4 w-4 shrink-0"
                    aria-hidden="true"
                  />
                </button>
              )}
            </div>
          </div>

          <p className="meta">
            {isCompleted ? "Total" : "Total até agora"},{" "}
            <span>{formatItemCount(items.length)}</span>, desde{" "}
            <span>{formatDateBR(trip.startedAt)}</span>
          </p>
          {/* Wraps so a long total pushes the button down instead of under it. */}
          <div className="mt-1 flex flex-wrap items-end justify-between gap-x-3 gap-y-2">
            <Price value={runningTotal} className="text-[2.5rem]" />

            {isCompleted ? (
              <p className="meta pb-1 text-right">
                Fechada em
                <br />
                {formatDateBR(trip.completedAt ?? trip.startedAt)}
              </p>
            ) : (
              <button
                type="button"
                onClick={handleFinalizeClick}
                disabled={completing || !itemsLoaded}
                className="btn btn-dark shrink-0 text-sm"
              >
                {completing && (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                )}
                Finalizar compra
              </button>
            )}
          </div>

          {itemsLoaded && unpricedItems.length > 0 && (
            <button
              type="button"
              onClick={() => setEditingItem(unpricedItems[0])}
              className="mt-3 flex min-h-11 w-full items-center justify-between gap-3 rounded-2xl bg-white px-4 py-2 text-left text-sm"
            >
              <span>
                <strong>{unpricedItems.length} sem preço</strong>, fora do total
              </span>
              <span className="shrink-0 font-semibold text-rose-700">
                Completar
              </span>
            </button>
          )}
        </div>
      </header>

      {connectionNote && (
        <p className="mx-auto w-full max-w-lg px-5 pt-3 text-sm text-slate-500">
          {connectionNote}
        </p>
      )}

      <main className="mx-auto w-full max-w-lg flex-1 px-4 pb-6">
        {isCompleted && (
          <p className="meta px-1 pt-4">
            <strong className="text-slate-900">Compra finalizada.</strong> Dá
            para tocar em um item e corrigir o valor; os gráficos acompanham.
          </p>
        )}

        {reconciliation ? (
          <ReconciliationSummary
            reconciliation={reconciliation}
            onReview={() => setShowReceiptSheet(true)}
          />
        ) : isCompleted ? (
          <section className="card my-4 p-5">
            <div className="mb-4 flex gap-3">
              <span
                className="tile bg-blue-100 text-blue-700"
                aria-hidden="true"
              >
                <ReceiptText className="h-5.5 w-5.5" />
              </span>
              <div>
                <h2 className="title-md">Conferir com Nota Fiscal</h2>
                <p className="meta mt-1">
                  Fotografe a nota e veja, item a item, o que foi cobrado
                  diferente do que você anotou.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setShowReceiptSheet(true)}
              className="btn btn-primary w-full"
            >
              Conferir nota
            </button>
          </section>
        ) : null}

        <section aria-label="Itens da compra">
          {!itemsLoaded && sortedItems.length === 0 ? (
            <div className="flex justify-center py-12">
              <Loader2
                className="h-6 w-6 animate-spin"
                aria-label="Carregando itens"
              />
            </div>
          ) : sortedItems.length === 0 ? (
            <div className="card mt-5 space-y-3 p-6">
              <span className="tile h-14 w-14 bg-amber-400" aria-hidden="true">
                <Mic className="h-7 w-7" />
              </span>
              <p className="title-lg">Sua lista está vazia</p>
              <p>
                Toque em <strong>Falar</strong> e diga o produto, a quantidade e
                o preço da etiqueta:
              </p>
              <p className="rounded-2xl bg-slate-100 p-4 font-semibold">
                &ldquo;dois leites condensados Moça, seis e cinquenta
                cada&rdquo;
              </p>
              <p className="meta">
                Pode falar vários, com uma pausa entre um e outro. Para digitar
                campo por campo, use + Manual.
              </p>
            </div>
          ) : (
            <ul className="space-y-2.5 pt-4">
              {sortedItems.map((item) => {
                const unitPriceLabel = formatUnitPriceLabel(item);
                const change = isCompleted
                  ? null
                  : comparePriceWithHistory(
                      productsByKey.get(item.canonicalKey),
                      item.normalizedUnit,
                      item.normalizedUnitPrice
                    )?.percent;
                const showChange =
                  typeof change === "number" &&
                  Math.abs(change) >= MIN_PRICE_CHANGE_PERCENT;

                return (
                  <li key={item.id} className="card overflow-hidden">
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
                        className={`flex min-h-19 items-center gap-2.5 px-3.5 py-3 text-left ${
                          item.id === lastAddedItemId
                            ? "bg-emerald-50"
                            : "bg-white"
                        }`}
                      >
                        <ProductTile name={item.canonicalName || item.name} />
                        <div className="min-w-0 flex-1">
                          <p className="line-clamp-2 font-semibold leading-snug break-words">
                            {item.name}
                          </p>
                          <p className="meta mt-0.5">
                            <span>
                              {formatQuantity(item.quantity)}{" "}
                              {formatUnit(item.unit)}
                            </span>
                            {item.brand && (
                              <>
                                {", "}
                                <span>{item.brand}</span>
                              </>
                            )}
                          </p>
                          {showChange && (
                            <p
                              className={`mt-0.5 text-xs font-semibold ${
                                change > 0 ? "text-rose-700" : "text-emerald-700"
                              }`}
                            >
                              {Math.abs(change)}%{" "}
                              {change > 0 ? "acima" : "abaixo"} da última compra
                            </p>
                          )}
                        </div>

                        <div className="shrink-0 text-right">
                          {item.totalPrice > 0 ? (
                            <>
                              <Price
                                value={item.totalPrice}
                                className="text-[1.375rem]"
                              />
                              {unitPriceLabel && (
                                <p className="meta mt-0.5 text-xs">
                                  {unitPriceLabel}
                                </p>
                              )}
                            </>
                          ) : (
                            <span className="tag-missing">Definir preço</span>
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

        {!isCompleted && !reconciliation && items.length > 0 && (
          <div className="pt-3 text-center">
            <button
              type="button"
              onClick={() => setShowReceiptSheet(true)}
              className="btn btn-text"
            >
              Já passou no caixa? Conferir nota
            </button>
          </div>
        )}
      </main>

      {/* Dock: sticky rather than fixed, so the list never hides behind it. */}
      <div className="dock sticky bottom-0 z-30 pb-[env(safe-area-inset-bottom)]">
        {undoBanner && (
          <div
            role="status"
            aria-live="polite"
            className="absolute inset-x-0 bottom-full px-4 pb-3"
          >
            <div className="mx-auto flex max-w-lg items-center justify-between gap-3 rounded-2xl bg-slate-900 py-1 pr-2 pl-4 text-sm text-white shadow-card">
              <p className="min-w-0 truncate">
                {undoBanner.kind === "added" ? (
                  <>
                    Adicionado: <strong>{undoBanner.name}</strong>,{" "}
                    {undoBanner.totalPrice > 0
                      ? formatBRL(undoBanner.totalPrice)
                      : "sem preço"}
                  </>
                ) : (
                  <>
                    Removido: <strong>{undoBanner.item.name}</strong>
                  </>
                )}
              </p>
              <button
                type="button"
                onClick={() => void handleUndoBannerAction()}
                className="min-h-12 shrink-0 px-3 font-semibold text-amber-400 focus-visible:outline-white"
              >
                Desfazer
              </button>
            </div>
          </div>
        )}

        <div className="mx-auto max-w-lg space-y-2.5 px-4 pt-4 pb-3">
          {actionError && (
            <p role="alert" className="note note-error">
              {actionError}
            </p>
          )}
          {voice.errorMessage && (
            <p role="alert" className="note note-error">
              {voice.errorMessage}
            </p>
          )}

          {voice.status === "listening" && (
            <p
              role="status"
              aria-live="polite"
              className="flex items-center justify-between gap-3 text-sm"
            >
              <span className="font-semibold text-rose-700">
                {voice.isSpeechDetected
                  ? "Ouvindo..."
                  : "Pode falar. Faça uma pausa entre os itens."}
              </span>
              {voice.pendingCount > 0 && (
                <span className="shrink-0">anotando {voice.pendingCount}</span>
              )}
            </p>
          )}

          {showQuickVoiceText && (
            <form onSubmit={handleQuickVoiceSubmit} className="flex gap-2">
              <input
                type="text"
                aria-label="Frase por voz"
                autoComplete="off"
                enterKeyHint="send"
                value={quickVoiceDraft}
                onChange={(e) => setQuickVoiceDraft(e.target.value)}
                placeholder="2 leites Moça 6,50 cada"
                className="field flex-1"
              />
              <button
                type="submit"
                aria-label="Enviar frase"
                disabled={
                  voice.status === "processing" || !quickVoiceDraft.trim()
                }
                className="btn btn-outline shrink-0"
              >
                {voice.status === "processing" ? (
                  <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
                ) : (
                  "Anotar"
                )}
              </button>
            </form>
          )}

          <div className="flex items-stretch gap-2">
            <button
              type="button"
              onClick={() => setManualOpen(true)}
              className="btn btn-outline min-h-14 shrink-0 px-3"
            >
              + Manual
            </button>

            <button
              type="button"
              onClick={voice.toggleVoice}
              disabled={voice.status === "processing"}
              className={`btn min-h-14 flex-1 ${
                voice.status === "listening" ? "btn-danger" : "btn-primary"
              }`}
            >
              {voice.status === "listening" ? (
                <>
                  <Square className="h-4 w-4 fill-current" aria-hidden="true" />
                  Parar
                </>
              ) : voice.status === "processing" ? (
                <>
                  <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
                  Anotando...
                </>
              ) : (
                <>
                  <Mic className="h-6 w-6" aria-hidden="true" />
                  Falar
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => setShowQuickVoiceText((prev) => !prev)}
              aria-label="Digitar frase de voz"
              aria-expanded={showQuickVoiceText}
              className={`btn min-h-14 shrink-0 flex-col gap-0.5 px-3 text-xs ${
                showQuickVoiceText
                  ? "btn-dark"
                  : "btn-outline"
              }`}
            >
              <MessageSquareText className="h-5 w-5" aria-hidden="true" />
              Frase
            </button>
          </div>
        </div>
      </div>

      <ManualAddSheet
        open={manualOpen}
        products={products}
        onClose={() => setManualOpen(false)}
        onSubmit={handleManualSubmit}
      />

      <ItemEditorSheet
        item={editingItem}
        products={products}
        showHistory={!isCompleted}
        onClose={() => setEditingItem(null)}
        onSave={handleSaveEditedItem}
        onDelete={async () => {
          if (!editingItem) return;
          // Undo must restore the latest version, not the one the editor opened.
          const current = items.find((item) => item.id === editingItem.id);
          await handleDeleteItem(current ?? editingItem);
        }}
      />

      {confirmingComplete && canWarnUnpriced && (
        <Sheet
          titleId="complete-trip-title"
          title={
            unpricedItems.length === 1
              ? "Falta o preço de 1 item"
              : `Falta o preço de ${unpricedItems.length} itens`
          }
          description={`O total de ${formatBRL(runningTotal)} não inclui ${
            unpricedItems.length === 1 ? "este item" : "estes itens"
          }.`}
          dismissible={!completing}
          onClose={() => setConfirmingComplete(false)}
          footer={
            <div className="flex flex-col gap-2">
              <button
                type="button"
                disabled={completing}
                onClick={() => {
                  setConfirmingComplete(false);
                  setEditingItem(unpricedItems[0]);
                }}
                className="btn btn-primary"
              >
                Completar preços
              </button>
              <button
                type="button"
                disabled={completing}
                onClick={() => void handleCompleteTrip()}
                className="btn btn-text"
              >
                {completing && (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                )}
                Finalizar mesmo assim
              </button>
            </div>
          }
        >
          <ul className="ruled">
            {unpricedItems.map((item) => (
              <li key={item.id} className="py-2.5 font-semibold">
                {item.name}
              </li>
            ))}
          </ul>
        </Sheet>
      )}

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

function ReconciliationSummary({
  reconciliation,
  onReview,
}: {
  reconciliation: ReceiptReconciliation;
  onReview: () => void;
}) {
  const isOk =
    reconciliation.status === "matched" || reconciliation.status === "applied";
  const delta = reconciliation.delta ?? 0;
  const label =
    reconciliation.status === "applied"
      ? "Ajustes aplicados"
      : reconciliation.status === "matched"
        ? "Nota conferida"
        : "Divergências na nota";

  return (
    <section
      aria-label="Status da conferência da nota fiscal"
      className="card my-4 p-5"
    >
      <div className="flex items-center justify-between gap-3">
        <h2 className="title-md flex items-center gap-2">
          <span
            className={`h-2.5 w-2.5 shrink-0 rounded-full ${
              isOk ? "bg-emerald-500" : "bg-rose-600"
            }`}
            aria-hidden="true"
          />
          {label}
        </h2>
        <button
          type="button"
          onClick={onReview}
          className="btn btn-text -mr-2 shrink-0 text-sm"
        >
          Reavaliar nota
        </button>
      </div>
      <dl className="mt-2 grid grid-cols-3 gap-2 rounded-2xl bg-slate-100 p-3 text-sm">
        <div>
          <dt className="text-xs text-slate-500">Anotado</dt>
          <dd className="font-semibold">
            {formatBRL(reconciliation.listTotal ?? 0)}
          </dd>
        </div>
        <div>
          <dt className="text-xs text-slate-500">Cobrado</dt>
          <dd className="font-semibold">
            {formatBRL(reconciliation.receiptTotal ?? 0)}
          </dd>
        </div>
        <div>
          <dt className="text-xs text-slate-500">Diferença</dt>
          <dd className="font-semibold">
            {Math.abs(delta) <= 0.05
              ? formatBRL(0)
              : `${delta > 0 ? "+" : "-"}${formatBRL(Math.abs(delta))}`}
          </dd>
        </div>
      </dl>
    </section>
  );
}
