"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Camera,
  Check,
  CheckCircle2,
  ImagePlus,
  Loader2,
  ReceiptText,
  RefreshCw,
  ShieldCheck,
  WifiOff,
  X,
} from "lucide-react";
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

function formatQuantity(qty: number): string {
  if (!Number.isFinite(qty)) return "1";
  return Number.isInteger(qty)
    ? String(qty)
    : qty.toLocaleString("pt-BR", { maximumFractionDigits: 3 });
}

function formatUnit(unit: UnitType): string {
  return unit === "l" ? "L" : unit;
}

function formatSignedDelta(delta: number): string {
  if (Math.abs(delta) <= 0.005) return formatBRL(0);
  const sign = delta > 0 ? "+" : "-";
  return `${sign}${formatBRL(Math.abs(delta))}`;
}

function getStatusBadgeConfig(status: ReconciliationMatchStatus): {
  label: string;
  className: string;
} {
  switch (status) {
    case "price_diff":
      return {
        label: "Preço diferente",
        className: "border-amber-200 bg-amber-50 text-amber-800",
      };
    case "qty_diff":
      return {
        label: "Qtd. diferente",
        className: "border-orange-200 bg-orange-50 text-orange-800",
      };
    case "missing_in_list":
      return {
        label: "Faltando na lista",
        className: "border-indigo-200 bg-indigo-50 text-indigo-800",
      };
    case "missing_in_receipt":
      return {
        label: "Só na lista",
        className: "border-slate-200 bg-slate-100 text-slate-700",
      };
    case "matched":
    default:
      return {
        label: "Conferido",
        className: "border-emerald-200 bg-emerald-50 text-emerald-700",
      };
  }
}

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

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !submitting) {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, onClose, submitting]);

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
    const badge = getStatusBadgeConfig(row.status);
    const isSelectable = row.status !== "matched";
    const isSelected = selectedRowIds.has(row.id);
    const title = row.receiptItem?.name || row.listItem?.name || "Item";
    const brand = row.receiptItem?.brand || row.listItem?.brand;

    const rowContent = (
      <>
        {isSelectable ? (
          <input
            type="checkbox"
            checked={isSelected}
            disabled={submitting}
            onChange={() => toggleRowSelection(row.id)}
            aria-label={`Selecionar ajuste para ${title}`}
            className="mt-0.5 h-5 w-5 shrink-0 rounded border-slate-300 text-emerald-600 focus:ring-emerald-600"
          />
        ) : (
          <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-emerald-700">
            <Check className="h-3.5 w-3.5" aria-hidden="true" />
          </span>
        )}

        <div className="min-w-0 flex-1 space-y-1.5">
          <div className="flex flex-wrap items-center justify-between gap-1.5">
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-bold text-slate-900">
                {title}
              </p>
              {brand && (
                <p className="truncate text-xs text-slate-500">{brand}</p>
              )}
            </div>

            <span
              className={`shrink-0 rounded-full border px-2 py-0.5 text-[11px] font-semibold ${badge.className}`}
            >
              {badge.label}
            </span>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="space-y-0.5 text-slate-600">
              {row.listItem && (
                <p>
                  <span className="font-semibold text-slate-500">Lista:</span>{" "}
                  {formatQuantity(row.listItem.quantity)}{" "}
                  {formatUnit(row.listItem.unit)} ·{" "}
                  <span className="font-semibold tabular-nums text-slate-800">
                    {formatBRL(row.listItem.totalPrice)}
                  </span>
                </p>
              )}
              {row.receiptItem && (
                <p>
                  <span className="font-semibold text-slate-500">Nota:</span>{" "}
                  {formatQuantity(row.receiptItem.quantity)}{" "}
                  {formatUnit(row.receiptItem.unit)} ·{" "}
                  <span className="font-semibold tabular-nums text-slate-900">
                    {formatBRL(row.receiptItem.totalPrice)}
                  </span>
                </p>
              )}
              {row.status === "missing_in_receipt" && (
                <p className="text-[11px] text-slate-500">
                  Marque se quiser remover este item da lista.
                </p>
              )}
            </div>

            {Math.abs(row.priceDelta) > 0.005 && (
              <span
                className={`shrink-0 rounded-lg px-2 py-0.5 text-xs font-bold tabular-nums ${
                  row.priceDelta > 0
                    ? "bg-rose-50 text-rose-700"
                    : "bg-emerald-50 text-emerald-700"
                }`}
              >
                {formatSignedDelta(row.priceDelta)}
              </span>
            )}
          </div>
        </div>
      </>
    );

    return (
      <li
        key={row.id}
        className={`rounded-2xl border transition ${
          isSelectable && isSelected
            ? "border-emerald-300 bg-emerald-50/40"
            : "border-slate-200 bg-white"
        }`}
      >
        {isSelectable ? (
          <label className="flex cursor-pointer items-start gap-3 p-3">
            {rowContent}
          </label>
        ) : (
          <div className="flex items-start gap-3 p-3">{rowContent}</div>
        )}
      </li>
    );
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/50 backdrop-blur-[1px] sm:items-center"
      onClick={(e) => {
        if (e.target === e.currentTarget && !submitting) {
          onClose();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="receipt-reconciliation-title"
        className="flex max-h-[90dvh] w-full max-w-lg flex-col rounded-t-3xl bg-white shadow-2xl sm:rounded-3xl"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-slate-100 px-5 pt-5 pb-4">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
              <ReceiptText className="h-5 w-5" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h2
                id="receipt-reconciliation-title"
                className="truncate text-lg font-bold text-slate-900"
              >
                Conferir nota fiscal
              </h2>
              <p className="truncate text-xs text-slate-500">
                {step === "capture"
                  ? "Compare sua lista com a nota do supermercado"
                  : "Revise os itens e escolha quais ajustes aplicar"}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            aria-label="Fechar"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-slate-100 text-slate-600 transition hover:bg-slate-200 disabled:opacity-50"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          {step === "capture" ? (
            <div className="space-y-4">
              {!isOnline && (
                <div
                  role="alert"
                  className="flex items-start gap-2.5 rounded-2xl border border-amber-300 bg-amber-50 p-3.5 text-amber-900"
                >
                  <WifiOff
                    className="mt-0.5 h-4 w-4 shrink-0 text-amber-700"
                    aria-hidden="true"
                  />
                  <p className="text-xs font-semibold leading-relaxed">
                    Conecte-se à internet para ler a nota fiscal.
                  </p>
                </div>
              )}

              {analyzing ? (
                <div
                  role="status"
                  aria-live="polite"
                  className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-emerald-200 bg-emerald-50/60 px-4 py-10 text-center"
                >
                  <Loader2
                    className="h-8 w-8 animate-spin text-emerald-600"
                    aria-hidden="true"
                  />
                  <div className="space-y-1">
                    <p className="text-sm font-bold text-emerald-950">
                      Comprimindo e lendo nota fiscal...
                    </p>
                    <p className="text-xs text-emerald-800/80">
                      Isso leva alguns segundos.
                    </p>
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <input
                    ref={cameraInputRef}
                    type="file"
                    accept="image/*"
                    capture="environment"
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
                    className="flex min-h-24 flex-col items-center justify-center gap-2 rounded-2xl border-2 border-emerald-200 bg-emerald-50/70 px-4 py-5 text-emerald-900 transition hover:border-emerald-400 hover:bg-emerald-50 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <Camera
                      className="h-7 w-7 text-emerald-600"
                      aria-hidden="true"
                    />
                    <span className="text-sm font-bold">
                      Tirar foto da nota
                    </span>
                  </button>

                  <input
                    ref={galleryInputRef}
                    type="file"
                    accept="image/*"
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
                    className="flex min-h-24 flex-col items-center justify-center gap-2 rounded-2xl border border-slate-200 bg-slate-50 px-4 py-5 text-slate-800 transition hover:border-slate-300 hover:bg-slate-100 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <ImagePlus
                      className="h-7 w-7 text-slate-600"
                      aria-hidden="true"
                    />
                    <span className="text-sm font-bold">
                      Escolher da galeria
                    </span>
                  </button>
                </div>
              )}

              {errorMessage && (
                <div
                  role="alert"
                  className="flex items-start gap-2.5 rounded-2xl border border-rose-200 bg-rose-50 p-3.5 text-rose-800"
                >
                  <AlertTriangle
                    className="mt-0.5 h-4 w-4 shrink-0 text-rose-600"
                    aria-hidden="true"
                  />
                  <p className="text-xs font-medium leading-relaxed">
                    {errorMessage}
                  </p>
                </div>
              )}

              <div className="flex items-start gap-2.5 rounded-2xl border border-slate-200 bg-slate-50/80 p-3.5 text-slate-600">
                <ShieldCheck
                  className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600"
                  aria-hidden="true"
                />
                <p className="text-xs leading-relaxed">
                  A foto é analisada na hora e descartada — apenas o resumo da
                  conferência é salvo.
                </p>
              </div>
            </div>
          ) : (
            report && (
              <div className="space-y-4">
                {/* Comparison summary card */}
                <section className="rounded-2xl border border-slate-200 bg-slate-50/80 p-4 space-y-3">
                  <div className="grid grid-cols-3 gap-2 text-center">
                    <div className="min-w-0 rounded-xl bg-white p-2.5 shadow-2xs">
                      <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                        Lista
                      </p>
                      <p className="mt-0.5 truncate text-xs font-extrabold tabular-nums text-slate-900 sm:text-sm">
                        {formatBRL(report.listTotal)}
                      </p>
                    </div>

                    <div className="min-w-0 rounded-xl bg-white p-2.5 shadow-2xs">
                      <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                        Nota Fiscal
                      </p>
                      <p className="mt-0.5 truncate text-xs font-extrabold tabular-nums text-slate-900 sm:text-sm">
                        {formatBRL(report.receiptTotal)}
                      </p>
                    </div>

                    <div className="min-w-0 rounded-xl bg-white p-2.5 shadow-2xs">
                      <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                        Diferença
                      </p>
                      {Math.abs(report.delta) <= PRICE_MATCH_TOLERANCE ? (
                        <p className="mt-0.5 flex items-center justify-center gap-1 truncate text-xs font-extrabold text-emerald-700">
                          <CheckCircle2
                            className="h-3.5 w-3.5 shrink-0"
                            aria-hidden="true"
                          />
                          Valores batem!
                        </p>
                      ) : (
                        <p
                          className={`mt-0.5 truncate text-xs font-extrabold tabular-nums sm:text-sm ${
                            report.delta > 0
                              ? "text-rose-700"
                              : "text-amber-700"
                          }`}
                        >
                          {formatSignedDelta(report.delta)}
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Status count pills */}
                  <div className="flex flex-wrap gap-1.5">
                    <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700">
                      Conferidos: {pillCounts.matched}
                    </span>
                    <span className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-[11px] font-semibold text-amber-800">
                      Divergências: {pillCounts.divergent}
                    </span>
                    <span className="inline-flex items-center gap-1 rounded-full border border-indigo-200 bg-indigo-50 px-2.5 py-0.5 text-[11px] font-semibold text-indigo-800">
                      Faltando na lista: {pillCounts.missingInList}
                    </span>
                    <span className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white px-2.5 py-0.5 text-[11px] font-semibold text-slate-700">
                      Só na lista: {pillCounts.missingInReceipt}
                    </span>
                  </div>
                </section>

                {/* Supermarket name update checkbox */}
                {showSupermarketToggle && report.receiptSupermarketName && (
                  <label className="flex cursor-pointer items-center gap-2.5 rounded-2xl border border-slate-200 bg-white p-3 text-xs font-medium text-slate-700">
                    <input
                      type="checkbox"
                      checked={shouldUpdateSupermarket}
                      disabled={submitting}
                      onChange={(e) =>
                        setShouldUpdateSupermarket(e.target.checked)
                      }
                      className="h-4 w-4 shrink-0 rounded border-slate-300 text-emerald-600 focus:ring-emerald-600"
                    />
                    <span>
                      Atualizar supermercado para{" "}
                      <strong className="font-bold text-slate-900">
                        {report.receiptSupermarketName}
                      </strong>
                    </span>
                  </label>
                )}

                {errorMessage && (
                  <div
                    role="alert"
                    className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700"
                  >
                    {errorMessage}
                  </div>
                )}

                {/* Rows */}
                <ul className="space-y-2">{report.rows.map(renderRow)}</ul>
              </div>
            )
          )}
        </div>

        {/* Footer (Step 2) */}
        {step === "review" && report && (
          <div className="border-t border-slate-100 bg-white px-5 pt-3.5 pb-[calc(1rem+env(safe-area-inset-bottom))] space-y-2.5">
            <button
              type="button"
              disabled={submitting}
              onClick={() => void handleApplyAdjustments()}
              className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 text-sm font-bold text-white shadow-sm transition hover:bg-emerald-700 active:scale-[0.99] disabled:opacity-60"
            >
              {submitting ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <Check className="h-4 w-4" aria-hidden="true" />
              )}
              {selectedCount > 0
                ? `Aplicar ajustes (${selectedCount})`
                : "Salvar conferência"}
            </button>

            <div className="flex items-center justify-between gap-2">
              {selectedCount > 0 ? (
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void handleSaveSummaryOnly()}
                  className="flex min-h-10 flex-1 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-semibold text-slate-700 transition hover:bg-slate-100 disabled:opacity-60"
                >
                  Salvar só o resumo
                </button>
              ) : (
                <span />
              )}

              <button
                type="button"
                disabled={submitting}
                onClick={handleResetToCapture}
                className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-xl px-3 text-xs font-semibold text-slate-600 transition hover:bg-slate-100 hover:text-slate-900 disabled:opacity-60"
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                Trocar foto
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
