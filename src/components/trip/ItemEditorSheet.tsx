"use client";

import React, { useState } from "react";
import { Loader2 } from "lucide-react";
import { ItemFields, useItemDraft } from "@/components/trip/ItemFields";
import { Sheet } from "@/components/ui/Sheet";
import { formatInputDecimal, parseDecimalInput } from "@/lib/format";
import {
  computeNormalizedUnitPrice,
  slugifyCanonicalKey,
} from "@/lib/normalization";
import type { UpdateItemInput } from "@/lib/repository/types";
import type { ProductSummary, ShoppingItem } from "@/types/grocery";

interface ItemEditorSheetProps {
  item: ShoppingItem | null;
  products: ProductSummary[];
  /** Off for finished trips, whose own prices are already part of the history. */
  showHistory?: boolean;
  onClose: () => void;
  onSave: (itemId: string, updates: UpdateItemInput) => Promise<void> | void;
  onDelete: (itemId: string) => Promise<void> | void;
}

function formatQuantityInput(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return "1";
  return String(value).replace(".", ",");
}

export function ItemEditorSheet({ item, ...props }: ItemEditorSheetProps) {
  return item ? <ItemEditorForm key={item.id} item={item} {...props} /> : null;
}

function ItemEditorForm({
  item,
  products,
  showHistory = true,
  onClose,
  onSave,
  onDelete,
}: Omit<ItemEditorSheetProps, "item"> & { item: ShoppingItem }) {
  const form = useItemDraft({
    name: item.name,
    brand: item.brand ?? "",
    quantityText: formatQuantityInput(item.quantity),
    unit: item.unit,
    unitPriceText: formatInputDecimal(item.unitPrice),
    totalPriceText: formatInputDecimal(item.totalPrice),
  });
  const { draft, patch, resolvePrices } = form;
  const [selectedCanonical, setSelectedCanonical] = useState<{
    canonicalKey: string;
    canonicalName: string;
  } | null>({
    canonicalKey: item.canonicalKey,
    canonicalName: item.canonicalName,
  });
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const handleFormSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const trimmedName = draft.name.trim();
    if (!trimmedName) {
      setErrorMessage("Informe o nome do produto.");
      return;
    }

    const qty = parseDecimalInput(draft.quantityText);
    if (qty <= 0) {
      setErrorMessage("Informe uma quantidade válida.");
      return;
    }

    setSaving(true);
    setErrorMessage(null);

    const exactProduct = products.find(
      (p) => p.canonicalName.toLowerCase() === trimmedName.toLowerCase()
    );
    const keptCanonical =
      selectedCanonical && trimmedName.toLowerCase() === item.name.toLowerCase()
        ? selectedCanonical
        : null;
    const canonical = exactProduct ?? keptCanonical;
    const canonicalName = canonical?.canonicalName ?? trimmedName;
    const canonicalKey =
      canonical?.canonicalKey ?? (slugifyCanonicalKey(canonicalName) || "item");
    const prices = resolvePrices(qty);

    try {
      await onSave(item.id, {
        name: trimmedName,
        canonicalKey,
        canonicalName,
        brand: draft.brand.trim(),
        quantity: qty,
        unit: draft.unit,
        ...prices,
        ...computeNormalizedUnitPrice(qty, draft.unit, prices.totalPrice),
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
    <Sheet
      titleId="edit-item-title"
      title="Editar item"
      description={
        item.rawTranscript ? (
          <p>Você falou: &ldquo;{item.rawTranscript}&rdquo;</p>
        ) : undefined
      }
      onClose={onClose}
    >
      <form onSubmit={handleFormSubmit} className="space-y-4">
        <ItemFields
          idPrefix="edit-item"
          form={form}
          products={products}
          autoFocus={item.totalPrice === 0 ? "price" : undefined}
          showHistory={showHistory}
          canonicalKey={selectedCanonical?.canonicalKey}
          onNameTyped={() => setSelectedCanonical(null)}
          onSelectProduct={(product) => {
            setSelectedCanonical(product);
            patch({ name: product.canonicalName });
          }}
        />

        {errorMessage && (
          <p role="alert" className="note note-error">
            {errorMessage}
          </p>
        )}

        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => void handleDeleteClick()}
            disabled={deleting || saving}
            className="btn btn-text btn-text-danger"
          >
            {deleting && (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            )}
            Excluir
          </button>
          <button
            type="submit"
            disabled={saving || deleting}
            className="btn btn-primary flex-1"
          >
            {saving && (
              <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
            )}
            Salvar alterações
          </button>
        </div>
      </form>
    </Sheet>
  );
}
