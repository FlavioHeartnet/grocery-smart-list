"use client";

import React, { useEffect, useMemo, useState } from "react";
import { Check, Loader2, Trash2, X } from "lucide-react";
import {
  computeNormalizedUnitPrice,
  formatBRL,
  slugifyCanonicalKey,
} from "@/lib/normalization";
import type { UpdateItemInput } from "@/lib/repository/types";
import type { ProductSummary, ShoppingItem, UnitType } from "@/types/grocery";

interface ItemEditorSheetProps {
  item: ShoppingItem | null;
  products: ProductSummary[];
  onClose: () => void;
  onSave: (itemId: string, updates: UpdateItemInput) => Promise<void> | void;
  onDelete: (itemId: string) => Promise<void> | void;
}

const UNIT_OPTIONS: { value: UnitType; label: string }[] = [
  { value: "un", label: "un" },
  { value: "kg", label: "kg" },
  { value: "g", label: "g" },
  { value: "l", label: "L" },
  { value: "ml", label: "ml" },
  { value: "pct", label: "pct" },
];

function parseDecimalInput(raw: string): number {
  const trimmed = raw.trim();
  if (!trimmed) return 0;

  let normalized: string;
  if (trimmed.includes(".") && trimmed.includes(",")) {
    normalized = trimmed.replace(/\./g, "").replace(",", ".");
  } else if (/^[1-9]\d{0,2}(\.\d{3})+$/.test(trimmed)) {
    normalized = trimmed.replace(/\./g, "");
  } else {
    normalized = trimmed.replace(",", ".");
  }

  const parsed = Number.parseFloat(normalized);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
}

function formatInputDecimal(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return "";
  return value.toFixed(2).replace(".", ",");
}

function formatQuantityInput(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return "1";
  return Number.isInteger(value)
    ? String(value)
    : String(value).replace(".", ",");
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

export function ItemEditorSheet({
  item,
  products,
  onClose,
  onSave,
  onDelete,
}: ItemEditorSheetProps) {
  const [name, setName] = useState("");
  const [selectedCanonical, setSelectedCanonical] = useState<{
    canonicalKey: string;
    canonicalName: string;
  } | null>(null);
  const [brand, setBrand] = useState("");
  const [quantityText, setQuantityText] = useState("1");
  const [unit, setUnit] = useState<UnitType>("un");
  const [unitPriceText, setUnitPriceText] = useState("");
  const [totalPriceText, setTotalPriceText] = useState("");
  const [lastPriceEdited, setLastPriceEdited] = useState<"unit" | "total">(
    "unit"
  );
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    if (item) {
      setName(item.name);
      setSelectedCanonical({
        canonicalKey: item.canonicalKey,
        canonicalName: item.canonicalName,
      });
      setBrand(item.brand ?? "");
      setQuantityText(formatQuantityInput(item.quantity));
      setUnit(item.unit);
      setUnitPriceText(formatInputDecimal(item.unitPrice));
      setTotalPriceText(formatInputDecimal(item.totalPrice));
      setLastPriceEdited("unit");
      setErrorMessage(null);
      setSaving(false);
      setDeleting(false);
    }
  }, [item]);

  useEffect(() => {
    if (!item) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [item, onClose]);

  const suggestions = useMemo(() => {
    const query = name.trim().toLowerCase();
    if (!query || products.length === 0) {
      return [];
    }
    return products
      .filter((p) => {
        const canonical = p.canonicalName.toLowerCase();
        return canonical.includes(query) && canonical !== query;
      })
      .slice(0, 5);
  }, [name, products]);

  const numericQty = useMemo(() => {
    const parsed = parseDecimalInput(quantityText);
    return parsed > 0 ? parsed : 1;
  }, [quantityText]);

  const numericUnitPrice = useMemo(
    () => round2(parseDecimalInput(unitPriceText)),
    [unitPriceText]
  );

  const numericTotalPrice = useMemo(
    () => round2(parseDecimalInput(totalPriceText)),
    [totalPriceText]
  );

  const normalizedPreview = useMemo(() => {
    if (numericTotalPrice <= 0) return null;
    return computeNormalizedUnitPrice(numericQty, unit, numericTotalPrice);
  }, [numericQty, unit, numericTotalPrice]);

  if (!item) {
    return null;
  }

  const handleQuantityChange = (nextRaw: string) => {
    setQuantityText(nextRaw);
    const nextQty = parseDecimalInput(nextRaw);
    if (nextQty <= 0) return;

    if (lastPriceEdited === "unit") {
      const uPrice = parseDecimalInput(unitPriceText);
      if (uPrice > 0) {
        setTotalPriceText(formatInputDecimal(round2(uPrice * nextQty)));
      }
    } else {
      const tPrice = parseDecimalInput(totalPriceText);
      if (tPrice > 0) {
        setUnitPriceText(formatInputDecimal(round2(tPrice / nextQty)));
      }
    }
  };

  const handleUnitPriceChange = (nextRaw: string) => {
    setUnitPriceText(nextRaw);
    setLastPriceEdited("unit");
    const uPrice = parseDecimalInput(nextRaw);
    if (uPrice <= 0) {
      setTotalPriceText("");
      return;
    }
    const qty = parseDecimalInput(quantityText) || 1;
    setTotalPriceText(formatInputDecimal(round2(uPrice * qty)));
  };

  const handleTotalPriceChange = (nextRaw: string) => {
    setTotalPriceText(nextRaw);
    setLastPriceEdited("total");
    const tPrice = parseDecimalInput(nextRaw);
    if (tPrice <= 0) {
      setUnitPriceText("");
      return;
    }
    const qty = parseDecimalInput(quantityText) || 1;
    setUnitPriceText(formatInputDecimal(round2(tPrice / qty)));
  };

  const handleSelectSuggestion = (product: ProductSummary) => {
    setName(product.canonicalName);
    setSelectedCanonical({
      canonicalKey: product.canonicalKey,
      canonicalName: product.canonicalName,
    });
  };

  const handleFormSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const trimmedName = name.trim();
    if (!trimmedName) {
      setErrorMessage("Informe o nome do produto.");
      return;
    }

    const qty = parseDecimalInput(quantityText);
    if (qty <= 0) {
      setErrorMessage("Informe uma quantidade válida.");
      return;
    }

    setSaving(true);
    setErrorMessage(null);

    const exactProduct = products.find(
      (p) => p.canonicalName.toLowerCase() === trimmedName.toLowerCase()
    );

    const keepOriginalCanonical =
      selectedCanonical &&
      trimmedName.toLowerCase() === item.name.toLowerCase();

    const canonicalName = exactProduct
      ? exactProduct.canonicalName
      : keepOriginalCanonical
        ? selectedCanonical.canonicalName
        : trimmedName;
    const canonicalKey = exactProduct
      ? exactProduct.canonicalKey
      : keepOriginalCanonical
        ? selectedCanonical.canonicalKey
        : slugifyCanonicalKey(canonicalName) || "item";

    const finalUnitPrice =
      numericUnitPrice > 0
        ? numericUnitPrice
        : numericTotalPrice > 0
          ? round2(numericTotalPrice / qty)
          : 0;
    const finalTotalPrice =
      numericTotalPrice > 0
        ? numericTotalPrice
        : finalUnitPrice > 0
          ? round2(finalUnitPrice * qty)
          : 0;

    const { normalizedUnitPrice, normalizedUnit } = computeNormalizedUnitPrice(
      qty,
      unit,
      finalTotalPrice
    );

    try {
      await onSave(item.id, {
        name: trimmedName,
        canonicalKey,
        canonicalName,
        brand: brand.trim(),
        quantity: qty,
        unit,
        unitPrice: finalUnitPrice,
        totalPrice: finalTotalPrice,
        normalizedUnitPrice,
        normalizedUnit,
      });
      onClose();
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : "Não foi possível salvar o item."
      );
      setSaving(false);
    }
  };

  const handleDeleteClick = async () => {
    setDeleting(true);
    setErrorMessage(null);
    try {
      await onDelete(item.id);
      onClose();
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : "Não foi possível excluir o item."
      );
      setDeleting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/50 backdrop-blur-[1px] sm:items-center"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="edit-item-title"
        className="w-full max-w-lg rounded-t-3xl bg-white p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] shadow-2xl sm:rounded-3xl"
      >
        <div className="mb-4 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h2
              id="edit-item-title"
              className="text-lg font-bold text-slate-900"
            >
              Editar item
            </h2>
            {item.rawTranscript && (
              <p className="truncate text-xs text-slate-500">
                Fala original: &ldquo;{item.rawTranscript}&rdquo;
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-slate-100 text-slate-600 transition hover:bg-slate-200"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleFormSubmit} className="space-y-3.5">
          <div className="space-y-1">
            <label
              htmlFor="edit-item-name"
              className="block text-sm font-semibold text-slate-700"
            >
              Produto
            </label>
            <input
              id="edit-item-name"
              type="text"
              list="edit-products-datalist"
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                setSelectedCanonical(null);
              }}
              className="min-h-12 w-full rounded-xl border border-slate-300 bg-slate-50/60 px-3.5 text-base text-slate-900 focus:border-emerald-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
            />
            <datalist id="edit-products-datalist">
              {products.map((product) => (
                <option
                  key={product.canonicalKey}
                  value={product.canonicalName}
                />
              ))}
            </datalist>

            {suggestions.length > 0 && (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {suggestions.map((product) => (
                  <button
                    key={product.canonicalKey}
                    type="button"
                    onClick={() => handleSelectSuggestion(product)}
                    className="rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
                  >
                    {product.canonicalName}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="space-y-1">
            <label
              htmlFor="edit-item-brand"
              className="block text-sm font-semibold text-slate-700"
            >
              Marca (opcional)
            </label>
            <input
              id="edit-item-brand"
              type="text"
              value={brand}
              onChange={(e) => setBrand(e.target.value)}
              placeholder="Ex.: Moça, Ypê, Camil..."
              className="min-h-11 w-full rounded-xl border border-slate-300 bg-slate-50/60 px-3.5 text-base text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <label
                htmlFor="edit-item-qty"
                className="block text-sm font-semibold text-slate-700"
              >
                Quantidade
              </label>
              <input
                id="edit-item-qty"
                type="text"
                inputMode="decimal"
                value={quantityText}
                onChange={(e) => handleQuantityChange(e.target.value)}
                className="min-h-11 w-full rounded-xl border border-slate-300 bg-slate-50/60 px-3.5 text-base text-slate-900 focus:border-emerald-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
              />
            </div>

            <div className="space-y-1">
              <label
                htmlFor="edit-item-unit"
                className="block text-sm font-semibold text-slate-700"
              >
                Unidade
              </label>
              <select
                id="edit-item-unit"
                value={unit}
                onChange={(e) => setUnit(e.target.value as UnitType)}
                className="min-h-11 w-full rounded-xl border border-slate-300 bg-slate-50/60 px-3 text-base font-medium text-slate-900 focus:border-emerald-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
              >
                {UNIT_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <label
                htmlFor="edit-item-unit-price"
                className="block text-sm font-semibold text-slate-700"
              >
                Preço unitário (R$)
              </label>
              <input
                id="edit-item-unit-price"
                type="text"
                inputMode="decimal"
                autoFocus={item.totalPrice === 0}
                value={unitPriceText}
                onChange={(e) => handleUnitPriceChange(e.target.value)}
                placeholder="0,00"
                className="min-h-11 w-full rounded-xl border border-slate-300 bg-slate-50/60 px-3.5 text-base text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
              />
            </div>

            <div className="space-y-1">
              <label
                htmlFor="edit-item-total-price"
                className="block text-sm font-semibold text-slate-700"
              >
                Preço total (R$)
              </label>
              <input
                id="edit-item-total-price"
                type="text"
                inputMode="decimal"
                value={totalPriceText}
                onChange={(e) => handleTotalPriceChange(e.target.value)}
                placeholder="0,00"
                className="min-h-11 w-full rounded-xl border border-slate-300 bg-slate-50/60 px-3.5 text-base text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
              />
            </div>
          </div>

          {normalizedPreview && normalizedPreview.normalizedUnitPrice > 0 && (
            <p className="rounded-xl bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-800">
              Preço normalizado:{" "}
              <span className="font-bold">
                {formatBRL(normalizedPreview.normalizedUnitPrice)}/
                {normalizedPreview.normalizedUnit}
              </span>
            </p>
          )}

          {errorMessage && (
            <p role="alert" className="text-sm font-medium text-rose-600">
              {errorMessage}
            </p>
          )}

          <div className="flex items-center gap-2.5 pt-1">
            <button
              type="button"
              onClick={() => void handleDeleteClick()}
              disabled={deleting || saving}
              className="flex min-h-12 items-center justify-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-4 text-sm font-semibold text-rose-700 transition hover:bg-rose-100 active:scale-[0.99] disabled:opacity-60"
            >
              {deleting ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <Trash2 className="h-4 w-4" aria-hidden="true" />
              )}
              Excluir
            </button>

            <button
              type="submit"
              disabled={saving || deleting}
              className="flex min-h-12 flex-1 items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 text-base font-semibold text-white shadow-sm transition hover:bg-emerald-700 active:scale-[0.99] disabled:opacity-60"
            >
              {saving ? (
                <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
              ) : (
                <Check className="h-5 w-5" aria-hidden="true" />
              )}
              Salvar alterações
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
