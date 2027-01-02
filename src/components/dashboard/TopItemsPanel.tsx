"use client";

import React, { useState } from "react";
import { formatPricePerUnit } from "@/lib/format";
import { formatBRL } from "@/lib/normalization";
import type { ProductSummary } from "@/types/grocery";

interface TopItemsPanelProps {
  expensiveProducts: ProductSummary[];
  relevantProducts: ProductSummary[];
  onSelectProduct?: (canonicalKey: string) => void;
}

type TopItemsTab = "expensive" | "relevant";

const TABS: { id: TopItemsTab; label: string }[] = [
  { id: "expensive", label: "Mais caros" },
  { id: "relevant", label: "Mais comprados" },
];

export function TopItemsPanel({
  expensiveProducts,
  relevantProducts,
  onSelectProduct,
}: TopItemsPanelProps) {
  const [activeTab, setActiveTab] = useState<TopItemsTab>("expensive");

  const items =
    activeTab === "expensive" ? expensiveProducts : relevantProducts;

  return (
    <section aria-label="Ranking de produtos">
      <h2 className="title-lg">Top itens</h2>
      <p className="meta mt-1 mb-3">
        Toque em um item para ver a evolução do preço.
      </p>

      <div
        role="tablist"
        aria-label="Critério de ranking"
        className="grid grid-cols-2 border-b-2 border-slate-900"
      >
        {TABS.map((tab) => (
          <button
            key={tab.id}
            id={`top-items-tab-${tab.id}`}
            type="button"
            role="tab"
            aria-selected={activeTab === tab.id}
            aria-controls="top-items-panel"
            onClick={() => setActiveTab(tab.id)}
            className={`min-h-12 rounded-t-md px-3 font-semibold ${
              activeTab === tab.id ? "bg-slate-900 text-white" : "text-slate-600"
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      <div
        id="top-items-panel"
        role="tabpanel"
        aria-labelledby={`top-items-tab-${activeTab}`}
      >
        {items.length === 0 ? (
          <p className="py-4">Nenhum produto registrado ainda.</p>
        ) : (
          <ol className="ruled">
            {items.map((product, index) => (
              <li key={product.canonicalKey}>
                <button
                  type="button"
                  onClick={() => onSelectProduct?.(product.canonicalKey)}
                  className="flex min-h-16 w-full items-center justify-between gap-3 py-2.5 text-left active:bg-slate-100"
                >
                  <span className="flex min-w-0 items-baseline gap-3">
                    <span className="title-md w-4 shrink-0 text-slate-500">
                      {index + 1}
                    </span>
                    <span className="min-w-0">
                      <span className="block truncate font-semibold">
                        {product.canonicalName}
                      </span>
                      <span className="meta block truncate">
                        {product.purchaseCount === 1
                          ? "1 compra"
                          : `${product.purchaseCount} compras`}
                        {product.lastSupermarket
                          ? `, ${product.lastSupermarket}`
                          : ""}
                      </span>
                    </span>
                  </span>

                  <span className="shrink-0 text-right tabular-nums">
                    <span className="block font-bold">
                      {activeTab === "expensive"
                        ? formatPricePerUnit(
                            product.maxUnitPrice,
                            product.normalizedUnit
                          )
                        : formatBRL(product.totalSpent)}
                    </span>
                    {product.lastUnitPrice > 0 && (
                      <span className="meta block">
                        último{" "}
                        {formatPricePerUnit(
                          product.lastUnitPrice,
                          product.normalizedUnit
                        )}
                      </span>
                    )}
                  </span>
                </button>
              </li>
            ))}
          </ol>
        )}
      </div>
    </section>
  );
}
