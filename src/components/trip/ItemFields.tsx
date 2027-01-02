"use client";

import React, { useMemo, useState } from "react";
import { Minus, Plus } from "lucide-react";
import {
  UNIT_OPTIONS,
  comparePriceWithHistory,
  formatInputDecimal,
  formatPricePerUnit,
  formatQuantity,
  parseDecimalInput,
  round2,
} from "@/lib/format";
import { computeNormalizedUnitPrice, formatDateBR } from "@/lib/normalization";
import type { ProductSummary, UnitType } from "@/types/grocery";

export interface ItemDraft {
  name: string;
  brand: string;
  quantityText: string;
  unit: UnitType;
  unitPriceText: string;
  totalPriceText: string;
}

const EMPTY_DRAFT: ItemDraft = {
  name: "",
  brand: "",
  quantityText: "1",
  unit: "un",
  unitPriceText: "",
  totalPriceText: "",
};

/**
 * Unit price before rounding, when the saved unit price is just the rounded
 * total / quantity (3 for 10,00 is stored as 3,33). Scaling from it keeps the
 * total exact. A larger gap is a real discount, so the typed price stands.
 */
function unroundedUnitPrice(draft: ItemDraft): number | null {
  const qty = parseDecimalInput(draft.quantityText);
  const unitPrice = parseDecimalInput(draft.unitPriceText);
  const total = parseDecimalInput(draft.totalPriceText);
  if (!(qty > 0 && unitPrice > 0 && total > 0)) return null;
  return round2(total / qty) === round2(unitPrice) ? total / qty : null;
}

/** Form state shared by the add and edit sheets; keeps unit and total price in step. */
export function useItemDraft(initial: Partial<ItemDraft> = {}) {
  const [draft, setDraft] = useState<ItemDraft>({ ...EMPTY_DRAFT, ...initial });
  const [lastPriceEdited, setLastPriceEdited] = useState<"unit" | "total">(
    "unit"
  );
  const [exactUnitPrice, setExactUnitPrice] = useState(() =>
    unroundedUnitPrice(draft)
  );

  const patch = (changes: Partial<ItemDraft>) =>
    setDraft((prev) => ({ ...prev, ...changes }));

  const setQuantity = (quantityText: string) => {
    const qty = parseDecimalInput(quantityText);
    const changes: Partial<ItemDraft> = { quantityText };
    if (qty > 0) {
      if (lastPriceEdited === "unit") {
        const unitPrice =
          exactUnitPrice ?? parseDecimalInput(draft.unitPriceText);
        if (unitPrice > 0) {
          changes.totalPriceText = formatInputDecimal(round2(unitPrice * qty));
        }
      } else {
        const total = parseDecimalInput(draft.totalPriceText);
        if (total > 0) {
          changes.unitPriceText = formatInputDecimal(round2(total / qty));
        }
      }
    }
    patch(changes);
  };

  const setUnitPrice = (unitPriceText: string) => {
    setLastPriceEdited("unit");
    setExactUnitPrice(null);
    const unitPrice = parseDecimalInput(unitPriceText);
    const qty = parseDecimalInput(draft.quantityText) || 1;
    patch({
      unitPriceText,
      totalPriceText:
        unitPrice > 0 ? formatInputDecimal(round2(unitPrice * qty)) : "",
    });
  };

  const setTotalPrice = (totalPriceText: string) => {
    setLastPriceEdited("total");
    const total = parseDecimalInput(totalPriceText);
    const qty = parseDecimalInput(draft.quantityText) || 1;
    patch({
      totalPriceText,
      unitPriceText: total > 0 ? formatInputDecimal(round2(total / qty)) : "",
    });
  };

  /** Final prices for submit; fills whichever side was left at zero. */
  const resolvePrices = (qty: number) => {
    const typedUnit = round2(parseDecimalInput(draft.unitPriceText));
    const typedTotal = round2(parseDecimalInput(draft.totalPriceText));
    const unitPrice =
      typedUnit > 0 ? typedUnit : typedTotal > 0 ? round2(typedTotal / qty) : 0;
    const totalPrice =
      typedTotal > 0 ? typedTotal : unitPrice > 0 ? round2(unitPrice * qty) : 0;
    return { unitPrice, totalPrice };
  };

  return { draft, patch, setQuantity, setUnitPrice, setTotalPrice, resolvePrices };
}

interface ItemFieldsProps {
  idPrefix: string;
  form: ReturnType<typeof useItemDraft>;
  products: ProductSummary[];
  onNameTyped: (name: string) => void;
  onSelectProduct: (product: ProductSummary) => void;
  autoFocus?: "name" | "price";
  /** Off for finished trips, whose own prices are already part of the history. */
  showHistory?: boolean;
  /** Key of the product currently resolved for this item, when it is known. */
  canonicalKey?: string;
}

export function ItemFields({
  idPrefix,
  form,
  products,
  onNameTyped,
  onSelectProduct,
  autoFocus,
  showHistory = true,
  canonicalKey,
}: ItemFieldsProps) {
  const { draft, patch, setQuantity, setUnitPrice, setTotalPrice } = form;
  const query = draft.name.trim().toLowerCase();

  const suggestions = useMemo(() => {
    if (!query) return [];
    return products
      .filter((product) => {
        const canonical = product.canonicalName.toLowerCase();
        return canonical.includes(query) && canonical !== query;
      })
      .slice(0, 5);
  }, [query, products]);

  const product = useMemo(
    () =>
      products.find((p) => p.canonicalKey === canonicalKey) ??
      products.find((p) => p.canonicalName.toLowerCase() === query),
    [products, canonicalKey, query]
  );

  const qty = parseDecimalInput(draft.quantityText) || 1;
  const { normalizedUnitPrice, normalizedUnit } = computeNormalizedUnitPrice(
    qty,
    draft.unit,
    round2(parseDecimalInput(draft.totalPriceText))
  );
  const comparison = showHistory
    ? comparePriceWithHistory(product, normalizedUnit, normalizedUnitPrice)
    : null;
  const countable = draft.unit === "un" || draft.unit === "pct";

  return (
    <div className="space-y-4">
      <div>
        <label htmlFor={`${idPrefix}-name`} className="label">
          Produto
        </label>
        <input
          id={`${idPrefix}-name`}
          type="text"
          autoComplete="off"
          autoFocus={autoFocus === "name"}
          value={draft.name}
          onChange={(e) => {
            patch({ name: e.target.value });
            onNameTyped(e.target.value);
          }}
          placeholder="Ex.: café, leite condensado"
          className="field"
        />
        {suggestions.length > 0 && (
          <div className="mt-2 flex flex-wrap gap-2">
            {suggestions.map((suggestion) => (
              <button
                key={suggestion.canonicalKey}
                type="button"
                onClick={() => onSelectProduct(suggestion)}
                className="choice"
              >
                {suggestion.canonicalName}
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="grid grid-cols-[3fr_2fr] gap-3">
        <div>
          <label htmlFor={`${idPrefix}-qty`} className="label">
            Quantidade
          </label>
          <div className="flex gap-1.5">
            {countable && (
              <button
                type="button"
                aria-label="Menos um"
                disabled={qty <= 1}
                onClick={() => setQuantity(formatQuantity(Math.max(1, qty - 1)))}
                className="btn btn-outline w-12 shrink-0 px-0"
              >
                <Minus className="h-5 w-5" aria-hidden="true" />
              </button>
            )}
            <input
              id={`${idPrefix}-qty`}
              type="text"
              inputMode="decimal"
              autoComplete="off"
              value={draft.quantityText}
              onFocus={(e) => e.target.select()}
              onChange={(e) => setQuantity(e.target.value)}
              className={`field ${countable ? "px-1 text-center" : ""}`}
            />
            {countable && (
              <button
                type="button"
                aria-label="Mais um"
                onClick={() => setQuantity(formatQuantity(qty + 1))}
                className="btn btn-outline w-12 shrink-0 px-0"
              >
                <Plus className="h-5 w-5" aria-hidden="true" />
              </button>
            )}
          </div>
        </div>

        <div>
          <label htmlFor={`${idPrefix}-unit`} className="label">
            Unidade
          </label>
          <select
            id={`${idPrefix}-unit`}
            value={draft.unit}
            onChange={(e) => patch({ unit: e.target.value as UnitType })}
            className="field"
          >
            {UNIT_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor={`${idPrefix}-unit-price`} className="label">
              Preço unitário (R$)
            </label>
            <input
              id={`${idPrefix}-unit-price`}
              type="text"
              inputMode="decimal"
              autoComplete="off"
              autoFocus={autoFocus === "price"}
              value={draft.unitPriceText}
              onFocus={(e) => e.target.select()}
              onChange={(e) => setUnitPrice(e.target.value)}
              placeholder="0,00"
              className="field font-semibold"
            />
          </div>
          <div>
            <label htmlFor={`${idPrefix}-total-price`} className="label">
              Preço total (R$)
            </label>
            <input
              id={`${idPrefix}-total-price`}
              type="text"
              inputMode="decimal"
              autoComplete="off"
              value={draft.totalPriceText}
              onFocus={(e) => e.target.select()}
              onChange={(e) => setTotalPrice(e.target.value)}
              placeholder="0,00"
              className="field font-semibold"
            />
          </div>
        </div>

        {(normalizedUnitPrice > 0 || comparison) && (
          <div className="meta mt-3 space-y-0.5 rounded-2xl bg-slate-100 px-4 py-3">
            {normalizedUnitPrice > 0 && (
              <p>
                Sai a{" "}
                <strong className="text-slate-900">
                  {formatPricePerUnit(normalizedUnitPrice, normalizedUnit)}
                </strong>
                {comparison && <PriceChange percent={comparison.percent} />}
              </p>
            )}
            {comparison && product && (
              <p>
                Última compra:{" "}
                {formatPricePerUnit(comparison.lastPrice, normalizedUnit)}
                {product.lastSupermarket ? `, ${product.lastSupermarket}` : ""},{" "}
                {formatDateBR(product.lastPurchasedAt)}
              </p>
            )}
          </div>
        )}
      </div>

      <div>
        <label htmlFor={`${idPrefix}-brand`} className="label">
          Marca (opcional)
        </label>
        <input
          id={`${idPrefix}-brand`}
          type="text"
          autoComplete="off"
          value={draft.brand}
          onChange={(e) => patch({ brand: e.target.value })}
          placeholder="Ex.: Moça, Ypê, Camil"
          className="field"
        />
      </div>
    </div>
  );
}

function PriceChange({ percent }: { percent: number | null }) {
  if (percent === null) return null;
  if (percent === 0) return <>, igual à última compra</>;
  return (
    <span
      className={
        percent > 0
          ? "font-semibold text-rose-700"
          : "font-semibold text-emerald-700"
      }
    >
      , {Math.abs(percent)}% {percent > 0 ? "acima" : "abaixo"} da última compra
    </span>
  );
}
