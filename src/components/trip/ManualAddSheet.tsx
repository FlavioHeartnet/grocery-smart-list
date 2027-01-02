"use client";

import React, { useState } from "react";
import { Loader2 } from "lucide-react";
import { ItemFields, useItemDraft } from "@/components/trip/ItemFields";
import { Sheet } from "@/components/ui/Sheet";
import { parseDecimalInput } from "@/lib/format";
import { slugifyCanonicalKey } from "@/lib/normalization";
import type { ProductSummary, UnitType } from "@/types/grocery";

export interface ManualItemFormValues {
  name: string;
  canonicalKey: string;
  canonicalName: string;
  brand?: string;
  quantity: number;
  unit: UnitType;
  unitPrice: number;
  totalPrice: number;
}

interface ManualAddSheetProps {
  open: boolean;
  products: ProductSummary[];
  onClose: () => void;
  onSubmit: (values: ManualItemFormValues) => Promise<void> | void;
}

export function ManualAddSheet({ open, ...props }: ManualAddSheetProps) {
  // Mounting per opening starts every item from a clean form.
  return open ? <ManualAddForm {...props} /> : null;
}

function ManualAddForm({
  products,
  onClose,
  onSubmit,
}: Omit<ManualAddSheetProps, "open">) {
  const form = useItemDraft();
  const { draft, patch, resolvePrices } = form;
  const [selected, setSelected] = useState<ProductSummary | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const handleSelectProduct = (product: ProductSummary) => {
    setSelected(product);
    patch({
      name: product.canonicalName,
      ...(product.normalizedUnit === "kg" || product.normalizedUnit === "l"
        ? { unit: product.normalizedUnit }
        : {}),
    });
  };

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

    setSubmitting(true);
    setErrorMessage(null);

    const exactProduct =
      selected?.canonicalName.toLowerCase() === trimmedName.toLowerCase()
        ? selected
        : products.find(
            (p) => p.canonicalName.toLowerCase() === trimmedName.toLowerCase()
          );
    const canonicalName = exactProduct?.canonicalName ?? trimmedName;
    const canonicalKey =
      exactProduct?.canonicalKey ?? (slugifyCanonicalKey(canonicalName) || "item");

    try {
      await onSubmit({
        name: trimmedName,
        canonicalKey,
        canonicalName,
        ...(draft.brand.trim() ? { brand: draft.brand.trim() } : {}),
        quantity: qty,
        unit: draft.unit,
        ...resolvePrices(qty),
      });
      onClose();
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : "Não foi possível adicionar o item."
      );
      setSubmitting(false);
    }
  };

  return (
    <Sheet
      titleId="manual-add-title"
      title="Adicionar item"
      description="Sem o preço agora? Deixe em branco e complete depois."
      onClose={onClose}
    >
      <form onSubmit={handleFormSubmit} className="space-y-4">
        <ItemFields
          idPrefix="manual-item"
          form={form}
          products={products}
          autoFocus="name"
          canonicalKey={selected?.canonicalKey}
          onNameTyped={() => setSelected(null)}
          onSelectProduct={handleSelectProduct}
        />

        {errorMessage && (
          <p role="alert" className="note note-error">
            {errorMessage}
          </p>
        )}

        <button
          type="submit"
          disabled={submitting}
          className="btn btn-primary w-full"
        >
          {submitting && (
            <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
          )}
          Adicionar à lista
        </button>
      </form>
    </Sheet>
  );
}
