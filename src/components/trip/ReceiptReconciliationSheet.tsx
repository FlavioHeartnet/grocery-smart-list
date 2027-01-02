"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { Camera, Check, ImagePlus, Loader2 } from "lucide-react";
import { Sheet } from "@/components/ui/Sheet";
import { formatQuantity, formatUnit } from "@/lib/format";
import { formatBRL, slugifyCanonicalKey } from "@/lib/normalization";
import { compressReceiptImage } from "@/lib/receipt/imageCompress";
import {
  buildReceiptReconciliationSummary,
  reconcileReceipt,
  type ReceiptOcrInput,
  type ReconciliationMatchStatus,
  type ReconciliationReport,
  type ReconciliationRow,
} from "@/lib/receipt/reconcile";
import { receiptOcrResultSchema } from "@/lib/receipt/schema";
import type { GroceryRepository } from "@/lib/repository/types";
import { matchExistingProduct } from "@/lib/voice/localParser";
import type {
  ProductSummary,
  ReceiptReconciliation,
  ShoppingItem,
  ShoppingTrip,
  UnitType,
} from "@/types/grocery";

export interface ReceiptReconciliationSheetProps {
  isOpen: boolean;
  onClose: () => void;
  trip: ShoppingTrip;
  items: ShoppingItem[];
  products: ProductSummary[];
  isOnline: boolean;
  userId: string;
  householdId: string;
  repository: GroceryRepository;
  onReconciled?: (summary: ReceiptReconciliation) => void;
}

const PRICE_MATCH_TOLERANCE = 0.05;
const MAX_RECEIPT_UPLOAD_BYTES = 4 * 1024 * 1024;
const FILE_TOO_LARGE_ERROR =
  "A foto ficou muito grande (acima de 4 MB). Tente tirar mais perto ou escolher outra imagem.";

function formatSignedDelta(delta: number): string {
  if (Math.abs(delta) <= 0.005) return formatBRL(0);
  const sign = delta > 0 ? "+" : "-";
  return `${sign}${formatBRL(Math.abs(delta))}`;
}

const STATUS_LABEL: Record<ReconciliationMatchStatus, string> = {
  price_diff: "Preço diferente",
  qty_diff: "Qtd. diferente",
  missing_in_list: "Faltando na lista",
  missing_in_receipt: "Só na lista",
  matched: "Conferido",
};

/** What needs a decision comes first; rows that already agree go last. */
const STATUS_ORDER: Record<ReconciliationMatchStatus, number> = {
  price_diff: 0,
  qty_diff: 1,
  missing_in_list: 2,
  missing_in_receipt: 3,
  matched: 4,
};

function buildInitialSelectedRowIds(report: ReconciliationReport): Set<string> {
  const selected = new Set<string>();
  for (const row of report.rows) {
    if (
      row.status === "price_diff" ||
      row.status === "qty_diff" ||
      row.status === "missing_in_list"
    ) {
      selected.add(row.id);
    }
  }
  return selected;
}

export function ReceiptReconciliationSheet({
  isOpen,
  onClose,
  trip,
  items,
  products,
  isOnline,
  userId,
  householdId,
  repository,
  onReconciled,
}: ReceiptReconciliationSheetProps) {
  const [step, setStep] = useState<"capture" | "review">("capture");
  const [analyzing, setAnalyzing] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [report, setReport] = useState<ReconciliationReport | null>(null);
  const [receiptData, setReceiptData] = useState<ReceiptOcrInput | null>(null);
  const [selectedRowIds, setSelectedRowIds] = useState<Set<string>>(
    () => new Set()
  );
  const [shouldUpdateSupermarket, setShouldUpdateSupermarket] = useState(false);

  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const galleryInputRef = useRef<HTMLInputElement | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const requestIdRef = useRef(0);
  const appliedRowIdsRef = useRef<Set<string>>(new Set());
  const simulatedItemsRef = useRef<ShoppingItem[] | null>(null);
  const prevTripIdRef = useRef(trip.id);

  useEffect(() => {
    const tripChanged = prevTripIdRef.current !== trip.id;
    prevTripIdRef.current = trip.id;
    if (!isOpen || tripChanged) {
      abortControllerRef.current?.abort();
      abortControllerRef.current = null;
      requestIdRef.current += 1;
      appliedRowIdsRef.current = new Set();
      simulatedItemsRef.current = null;
      setStep("capture");
      setAnalyzing(false);
      setSubmitting(false);
      setErrorMessage(null);
      setReport(null);
      setReceiptData(null);
      setSelectedRowIds(new Set());
      setShouldUpdateSupermarket(false);
    }
  }, [isOpen, trip.id]);

  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
      abortControllerRef.current = null;
      requestIdRef.current += 1;
    };
  }, []);

  const showSupermarketToggle = useMemo(() => {
    const detected = report?.receiptSupermarketName?.trim();
    if (!detected) return false;
    const current = (trip.supermarketName ?? "").trim();
    return detected.toLowerCase() !== current.toLowerCase();
  }, [report?.receiptSupermarketName, trip.supermarketName]);

  const pillCounts = useMemo(() => {
    if (!report) {
      return {
        matched: 0,
        divergent: 0,
        missingInList: 0,
        missingInReceipt: 0,
      };
    }
    const divergent = report.rows.filter(
      (r) => r.status === "price_diff" || r.status === "qty_diff"
    ).length;
    return {
      matched: report.matchedCount,
      divergent,
      missingInList: report.missingInListCount,
      missingInReceipt: report.missingInReceiptCount,
    };
  }, [report]);

  const orderedRows = useMemo(
    () =>
      report
        ? [...report.rows].sort(
            (a, b) => STATUS_ORDER[a.status] - STATUS_ORDER[b.status]
          )
        : [],
    [report]
  );

  const selectedCount = useMemo(() => {
    if (!report) return 0;
    return report.rows.filter(
      (row) => row.status !== "matched" && selectedRowIds.has(row.id)
    ).length;
  }, [report, selectedRowIds]);

  if (!isOpen) {
    return null;
  }

  const handleResetToCapture = () => {
    if (submitting) return;
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    requestIdRef.current += 1;
    appliedRowIdsRef.current = new Set();
    simulatedItemsRef.current = null;
    setStep("capture");
    setAnalyzing(false);
    setReport(null);
    setReceiptData(null);
    setSelectedRowIds(new Set());
    setShouldUpdateSupermarket(false);
    setErrorMessage(null);
  };

  const handleFileSelected = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || analyzing || submitting) return;

    if (!isOnline) {
      setErrorMessage("Conecte-se à internet para ler a nota fiscal.");
      return;
    }

    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;
    const myRequestId = ++requestIdRef.current;
    appliedRowIdsRef.current = new Set();
    simulatedItemsRef.current = null;

    setAnalyzing(true);
    setErrorMessage(null);

    try {
      const compressed = await compressReceiptImage(file);
      if (controller.signal.aborted || myRequestId !== requestIdRef.current) {
        return;
      }

      if (compressed.size > MAX_RECEIPT_UPLOAD_BYTES) {
        setErrorMessage(FILE_TOO_LARGE_ERROR);
        return;
      }

      const formData = new FormData();
      const uploadName = file.name?.trim() || "nota-fiscal.jpg";
      formData.append("image", compressed, uploadName);
      formData.append(
        "existingProducts",
        JSON.stringify(
          products.map((p) => ({
            canonicalKey: p.canonicalKey,
            canonicalName: p.canonicalName,
          }))
        )
      );

      const response = await fetch("/api/receipt/ocr", {
        method: "POST",
        body: formData,
        signal: controller.signal,
      });

      if (controller.signal.aborted || myRequestId !== requestIdRef.current) {
        return;
      }

      if (response.status === 413) {
        setErrorMessage(FILE_TOO_LARGE_ERROR);
        return;
      }

      const payload = (await response.json().catch(() => null)) as {
        receipt?: unknown;
        error?: string;
      } | null;

      if (controller.signal.aborted || myRequestId !== requestIdRef.current) {
        return;
      }

      if (!response.ok) {
        setErrorMessage(
          payload?.error ||
            "Não foi possível ler a nota fiscal. Tente tirar outra foto com boa iluminação."
        );
        return;
      }

      const parsed = receiptOcrResultSchema.safeParse(payload?.receipt);
      if (!parsed.success) {
        setErrorMessage(
          "A resposta da leitura da nota veio incompleta. Tente enviar outra foto."
        );
        return;
      }

      const parsedReceipt = parsed.data;
      if (
        parsedReceipt.items.length === 0 &&
        parsedReceipt.receiptTotal === 0
      ) {
        setErrorMessage(
          "Não conseguimos identificar itens ou valores nesta foto. Tente fotografar a nota de perto e bem iluminada."
        );
        return;
      }

      const receiptInput: ReceiptOcrInput = {
        ...(parsedReceipt.supermarketName
          ? { supermarketName: parsedReceipt.supermarketName }
          : {}),
        ...(parsedReceipt.date ? { date: parsedReceipt.date } : {}),
        items: parsedReceipt.items.map((item) => ({
          name: item.name,
          ...(item.brand ? { brand: item.brand } : {}),
          quantity: item.quantity,
          unit: item.unit,
          unitPrice: item.unitPrice,
          totalPrice: item.totalPrice,
          ...(item.rawLine ? { rawLine: item.rawLine } : {}),
        })),
        receiptTotal: parsedReceipt.receiptTotal,
        ...(typeof parsedReceipt.confidence === "number"
          ? { confidence: parsedReceipt.confidence }
          : {}),
        ...(parsedReceipt.notes ? { notes: parsedReceipt.notes } : {}),
      };

      const nextReport = reconcileReceipt(items, receiptInput);
      setReceiptData(receiptInput);
      setReport(nextReport);
      setSelectedRowIds(buildInitialSelectedRowIds(nextReport));

      const detectedSupermarket = nextReport.receiptSupermarketName?.trim();
      const existingSupermarket = (trip.supermarketName ?? "").trim();
      setShouldUpdateSupermarket(
        Boolean(detectedSupermarket && !existingSupermarket)
      );

      setStep("review");
    } catch {
      if (controller.signal.aborted || myRequestId !== requestIdRef.current) {
        return;
      }
      setErrorMessage(
        "Erro de conexão ao analisar a nota fiscal. Verifique sua internet e tente novamente."
      );
    } finally {
      if (myRequestId === requestIdRef.current) {
        if (abortControllerRef.current === controller) {
          abortControllerRef.current = null;
        }
        setAnalyzing(false);
      }
    }
  };

  const toggleRowSelection = (rowId: string) => {
    if (appliedRowIdsRef.current.has(rowId)) return;
    setSelectedRowIds((prev) => {
      const next = new Set(prev);
      if (next.has(rowId)) {
        next.delete(rowId);
      } else {
        next.add(rowId);
      }
      return next;
    });
  };

  const handleApplyAdjustments = async () => {
    if (!report || submitting) return;
    setSubmitting(true);
    setErrorMessage(null);

    try {
      const selectedRows = report.rows.filter(
        (row) =>
          row.status !== "matched" &&
          selectedRowIds.has(row.id) &&
          !appliedRowIdsRef.current.has(row.id)
      );

      const existingProducts = products.map((p) => ({
        canonicalKey: p.canonicalKey,
        canonicalName: p.canonicalName,
      }));

      let nextItems: ShoppingItem[] = [
        ...(simulatedItemsRef.current ?? items),
      ];
      let appliedAny = appliedRowIdsRef.current.size > 0;

      for (const row of selectedRows) {
        if (
          (row.status === "price_diff" || row.status === "qty_diff") &&
          row.listItem &&
          row.receiptItem
        ) {
          const updatedItem = await repository.updateItem(
            householdId,
            trip.id,
            row.listItem.id,
            {
              quantity: row.receiptItem.quantity,
              unit: row.receiptItem.unit,
              unitPrice: row.receiptItem.unitPrice,
              totalPrice: row.receiptItem.totalPrice,
              ...(row.receiptItem.brand && !row.listItem.brand
                ? { brand: row.receiptItem.brand }
                : {}),
            }
          );

          const fallbackUpdated: ShoppingItem = {
            ...row.listItem,
            quantity: row.receiptItem.quantity,
            unit: row.receiptItem.unit,
            unitPrice: row.receiptItem.unitPrice,
            totalPrice: row.receiptItem.totalPrice,
            ...(row.receiptItem.brand && !row.listItem.brand
              ? { brand: row.receiptItem.brand }
              : {}),
          };
          const resolvedUpdated =
            updatedItem &&
            typeof updatedItem.id === "string" &&
            typeof updatedItem.totalPrice === "number"
              ? updatedItem
              : fallbackUpdated;

          const idx = nextItems.findIndex(
            (item) => item.id === row.listItem!.id
          );
          if (idx >= 0) {
            nextItems[idx] = resolvedUpdated;
          }

          appliedRowIdsRef.current.add(row.id);
          simulatedItemsRef.current = [...nextItems];
          setSelectedRowIds((prev) => {
            const next = new Set(prev);
            next.delete(row.id);
            return next;
          });
          appliedAny = true;
        } else if (row.status === "missing_in_list" && row.receiptItem) {
          const matchedProduct = matchExistingProduct(
            row.receiptItem.name,
            existingProducts
          );
          const canonicalKey = (
            matchedProduct.canonicalKey ||
            slugifyCanonicalKey(row.receiptItem.name) ||
            "item"
          ).slice(0, 120);
          const canonicalName =
            matchedProduct.canonicalName || row.receiptItem.name;

          const createdItem = await repository.addItem(householdId, trip.id, {
            name: row.receiptItem.name,
            canonicalKey,
            canonicalName,
            ...(row.receiptItem.brand ? { brand: row.receiptItem.brand } : {}),
            quantity: row.receiptItem.quantity,
            unit: row.receiptItem.unit,
            unitPrice: row.receiptItem.unitPrice,
            totalPrice: row.receiptItem.totalPrice,
            inputMethod: "manual",
            createdBy: userId,
          });

          const nowIso = new Date().toISOString();
          const fallbackCreated: ShoppingItem = {
            id: `receipt-added-${row.id}`,
            name: row.receiptItem.name,
            canonicalKey,
            canonicalName,
            ...(row.receiptItem.brand ? { brand: row.receiptItem.brand } : {}),
            quantity: row.receiptItem.quantity,
            unit: row.receiptItem.unit,
            unitPrice: row.receiptItem.unitPrice,
            normalizedUnitPrice: row.receiptItem.unitPrice,
            normalizedUnit:
              row.receiptItem.unit === "kg" || row.receiptItem.unit === "g"
                ? "kg"
                : row.receiptItem.unit === "l" || row.receiptItem.unit === "ml"
                  ? "l"
                  : "un",
            totalPrice: row.receiptItem.totalPrice,
            inputMethod: "manual",
            createdBy: userId,
            createdAt: nowIso,
            updatedAt: nowIso,
          };
          const resolvedCreated =
            createdItem &&
            typeof createdItem.id === "string" &&
            typeof createdItem.totalPrice === "number"
              ? createdItem
              : fallbackCreated;
          nextItems.push(resolvedCreated);

          appliedRowIdsRef.current.add(row.id);
          simulatedItemsRef.current = [...nextItems];
          setSelectedRowIds((prev) => {
            const next = new Set(prev);
            next.delete(row.id);
            return next;
          });
          appliedAny = true;
        } else if (row.status === "missing_in_receipt" && row.listItem) {
          await repository.deleteItem(householdId, trip.id, row.listItem.id);
          nextItems = nextItems.filter((item) => item.id !== row.listItem!.id);

          appliedRowIdsRef.current.add(row.id);
          simulatedItemsRef.current = [...nextItems];
          setSelectedRowIds((prev) => {
            const next = new Set(prev);
            next.delete(row.id);
            return next;
          });
          appliedAny = true;
        }
      }

      const postReport = receiptData
        ? reconcileReceipt(nextItems, receiptData)
        : report;
      const summary = buildReceiptReconciliationSummary(postReport, {
        applied: appliedAny,
      });

      await repository.updateTrip(householdId, trip.id, {
        receiptReconciliation: summary,
        ...(shouldUpdateSupermarket && report.receiptSupermarketName
          ? { supermarketName: report.receiptSupermarketName }
          : {}),
      });

      onReconciled?.(summary);
      onClose();
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : "Não foi possível salvar os ajustes da conferência."
      );
      setSubmitting(false);
    }
  };

  const handleSaveSummaryOnly = async () => {
    if (!report || submitting) return;
    setSubmitting(true);
    setErrorMessage(null);

    try {
      const summary = buildReceiptReconciliationSummary(report, {
        applied: false,
      });

      await repository.updateTrip(householdId, trip.id, {
        receiptReconciliation: summary,
        ...(shouldUpdateSupermarket && report.receiptSupermarketName
          ? { supermarketName: report.receiptSupermarketName }
          : {}),
      });

      onReconciled?.(summary);
      onClose();
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : "Não foi possível salvar o resumo da conferência."
      );
      setSubmitting(false);
    }
  };

  const renderRow = (row: ReconciliationRow) => {
    const isSelectable = row.status !== "matched";
    const title = row.receiptItem?.name || row.listItem?.name || "Item";
    const brand = row.receiptItem?.brand || row.listItem?.brand;

    const content = (
      <>
        {isSelectable ? (
          <input
            type="checkbox"
            checked={selectedRowIds.has(row.id)}
            disabled={submitting}
            onChange={() => toggleRowSelection(row.id)}
            aria-label={`Selecionar ajuste para ${title}`}
            className="h-6 w-6 shrink-0"
          />
        ) : (
          <Check
            className="h-6 w-6 shrink-0 text-emerald-700"
            aria-hidden="true"
          />
        )}

        <div className="min-w-0 flex-1">
          <p className="font-semibold leading-snug">{title}</p>
          {brand && <p className="meta">{brand}</p>}
          <p
            className={`text-sm font-semibold ${
              isSelectable ? "text-rose-700" : "text-emerald-700"
            }`}
          >
            {STATUS_LABEL[row.status]}
          </p>

          <dl className="mt-1.5 grid grid-cols-[1fr_1fr_auto] gap-x-3 text-sm">
            <AmountCell label="Anotado" item={row.listItem} />
            <AmountCell label="Cobrado" item={row.receiptItem} />
            {Math.abs(row.priceDelta) > 0.005 && (
              <div className="text-right">
                <dt className="meta">Diferença</dt>
                <dd
                  className={`font-bold ${
                    row.priceDelta > 0 ? "text-rose-700" : "text-emerald-700"
                  }`}
                >
                  {formatSignedDelta(row.priceDelta)}
                </dd>
              </div>
            )}
          </dl>

          {row.status === "missing_in_receipt" && (
            <p className="meta mt-1">Marque para remover este item da lista.</p>
          )}
        </div>
      </>
    );

    return (
      <li key={row.id}>
        {isSelectable ? (
          <label className="flex items-start gap-3 py-3.5">{content}</label>
        ) : (
          <div className="flex items-start gap-3 py-3.5">{content}</div>
        )}
      </li>
    );
  };

  const isReview = step === "review" && report !== null;

  return (
    <Sheet
      titleId="receipt-reconciliation-title"
      title="Conferir nota fiscal"
      description={
        isReview
          ? "Marque o que deve ser corrigido na lista."
          : "Compare o que você anotou com o que foi cobrado."
      }
      dismissible={!submitting}
      onClose={onClose}
      footer={
        isReview ? (
          <div className="space-y-1">
            <button
              type="button"
              disabled={submitting}
              onClick={() => void handleApplyAdjustments()}
              className="btn btn-primary w-full"
            >
              {submitting && (
                <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
              )}
              {selectedCount > 0
                ? `Aplicar ajustes (${selectedCount})`
                : "Salvar conferência"}
            </button>
            <div className="flex justify-between gap-2">
              <button
                type="button"
                disabled={submitting}
                onClick={handleResetToCapture}
                className="btn btn-text"
              >
                Trocar foto
              </button>
              {selectedCount > 0 && (
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void handleSaveSummaryOnly()}
                  className="btn btn-text"
                >
                  Salvar só o resumo
                </button>
              )}
            </div>
          </div>
        ) : undefined
      }
    >
      {isReview ? (
        <div className="space-y-4">
          <section aria-label="Comparação dos totais">
            <dl className="grid grid-cols-3 gap-2 rounded-2xl bg-slate-100 p-3 text-sm">
              <div>
                <dt className="meta">Anotado</dt>
                <dd className="font-bold">{formatBRL(report.listTotal)}</dd>
              </div>
              <div>
                <dt className="meta">Cobrado</dt>
                <dd className="font-bold">{formatBRL(report.receiptTotal)}</dd>
              </div>
              <div>
                <dt className="meta">Diferença</dt>
                <dd
                  className={`font-bold ${
                    Math.abs(report.delta) <= PRICE_MATCH_TOLERANCE
                      ? "text-emerald-700"
                      : report.delta > 0
                        ? "text-rose-700"
                        : ""
                  }`}
                >
                  {Math.abs(report.delta) <= PRICE_MATCH_TOLERANCE
                    ? "Valores batem"
                    : formatSignedDelta(report.delta)}
                </dd>
              </div>
            </dl>

            <ul className="meta mt-3 flex flex-wrap gap-x-4 gap-y-0.5">
              <li>Divergências: {pillCounts.divergent}</li>
              <li>Faltando na lista: {pillCounts.missingInList}</li>
              <li>Só na lista: {pillCounts.missingInReceipt}</li>
              <li>Conferidos: {pillCounts.matched}</li>
            </ul>
          </section>

          {showSupermarketToggle && report.receiptSupermarketName && (
            <label className="flex min-h-12 items-center gap-3">
              <input
                type="checkbox"
                checked={shouldUpdateSupermarket}
                disabled={submitting}
                onChange={(e) => setShouldUpdateSupermarket(e.target.checked)}
                className="h-6 w-6 shrink-0"
              />
              <span>
                Atualizar supermercado para{" "}
                <strong>{report.receiptSupermarketName}</strong>
              </span>
            </label>
          )}

          {errorMessage && (
            <p role="alert" className="note note-error">
              {errorMessage}
            </p>
          )}

          <ul className="ruled border-t border-slate-200">{orderedRows.map(renderRow)}</ul>
        </div>
      ) : (
        <div className="space-y-4">
          {!isOnline && (
            <p role="alert" className="note note-warn">
              Conecte-se à internet para ler a nota fiscal.
            </p>
          )}

          {analyzing ? (
            <div
              role="status"
              aria-live="polite"
              className="flex items-center gap-3 py-8"
            >
              <Loader2
                className="h-7 w-7 shrink-0 animate-spin"
                aria-hidden="true"
              />
              <div>
                <p className="title-md">Lendo a nota...</p>
                <p className="meta">Isso leva alguns segundos.</p>
              </div>
            </div>
          ) : (
            <div className="flex flex-col gap-2">
              <input
                ref={cameraInputRef}
                type="file"
                accept="image/*"
                capture="environment"
                tabIndex={-1}
                disabled={!isOnline || analyzing}
                onChange={(e) => void handleFileSelected(e)}
                aria-label="Tirar foto da nota"
                data-testid="receipt-camera-input"
                className="sr-only"
              />
              <button
                type="button"
                disabled={!isOnline || analyzing}
                onClick={() => cameraInputRef.current?.click()}
                className="btn btn-primary min-h-16"
              >
                <Camera className="h-6 w-6" aria-hidden="true" />
                Tirar foto da nota
              </button>

              <input
                ref={galleryInputRef}
                type="file"
                accept="image/*"
                tabIndex={-1}
                disabled={!isOnline || analyzing}
                onChange={(e) => void handleFileSelected(e)}
                aria-label="Escolher da galeria"
                data-testid="receipt-gallery-input"
                className="sr-only"
              />
              <button
                type="button"
                disabled={!isOnline || analyzing}
                onClick={() => galleryInputRef.current?.click()}
                className="btn btn-outline"
              >
                <ImagePlus className="h-5 w-5" aria-hidden="true" />
                Escolher da galeria
              </button>
            </div>
          )}

          {errorMessage && (
            <p role="alert" className="note note-error">
              {errorMessage}
            </p>
          )}

          <p className="meta">
            A foto é analisada na hora e descartada. Só o resumo da conferência
            fica salvo.
          </p>
        </div>
      )}
    </Sheet>
  );
}

function AmountCell({
  label,
  item,
}: {
  label: string;
  item?: { quantity: number; unit: UnitType; totalPrice: number };
}) {
  return (
    <div>
      <dt className="meta">{label}</dt>
      <dd className="font-semibold">
        {item ? (
          <>
            {formatBRL(item.totalPrice)}
            <span className="meta block font-normal">
              {formatQuantity(item.quantity)} {formatUnit(item.unit)}
            </span>
          </>
        ) : (
          "não consta"
        )}
      </dd>
    </div>
  );
}
