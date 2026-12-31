"use client";

import React, { useState } from "react";
import { Award, Flame, Store } from "lucide-react";
import { formatBRL } from "@/lib/normalization";
import type { ProductSummary } from "@/types/grocery";

interface TopItemsPanelProps {
  expensiveProducts: ProductSummary[];
  relevantProducts: ProductSummary[];
  onSelectProduct?: (canonicalKey: string) => void;
}

type TopItemsTab = "expensive" | "relevant";

export function TopItemsPanel({
  expensiveProducts,
  relevantProducts,
  onSelectProduct,
}: TopItemsPanelProps) {
  const [activeTab, setActiveTab] = useState<TopItemsTab>("expensive");

  const items =
    activeTab === "expensive" ? expensiveProducts : relevantProducts;

  return (
    <section
      aria-label="Ranking de produtos"
      className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs space-y-3"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
            <Award className="h-4 w-4" aria-hidden="true" />
          </div>
          <div>
            <h2 className="text-sm font-bold text-slate-900">Top Itens</h2>
            <p className="text-xs text-slate-500">
              Toque em um item para ver sua evolução de preço
            </p>
          </div>
        </div>
      </div>

      <div
        role="tablist"
        aria-label="Critério de ranking"
        className="grid grid-cols-2 gap-1.5 rounded-xl bg-slate-100 p-1"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "expensive"}
          onClick={() => setActiveTab("expensive")}
          className={`flex min-h-9 items-center justify-center gap-1.5 rounded-lg px-3 text-xs font-semibold transition ${
            activeTab === "expensive"
              ? "bg-white text-slate-900 shadow-2xs"
              : "text-slate-600 hover:text-slate-900"
          }`}
        >
          <Flame className="h-3.5 w-3.5 text-rose-500" aria-hidden="true" />
          Mais caros
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "relevant"}
          onClick={() => setActiveTab("relevant")}
          className={`flex min-h-9 items-center justify-center gap-1.5 rounded-lg px-3 text-xs font-semibold transition ${
            activeTab === "relevant"
              ? "bg-white text-slate-900 shadow-2xs"
              : "text-slate-600 hover:text-slate-900"
          }`}
        >
          <Award className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
          Mais comprados
        </button>
      </div>

      {items.length === 0 ? (
        <p className="rounded-xl bg-slate-50 p-4 text-center text-xs text-slate-500">
          Nenhum produto registrado ainda.
        </p>
      ) : (
        <ul className="divide-y divide-slate-100">
          {items.map((product, index) => (
            <li key={product.canonicalKey}>
              <button
                type="button"
                onClick={() => onSelectProduct?.(product.canonicalKey)}
                className="flex w-full items-center justify-between gap-3 py-2.5 text-left transition hover:bg-slate-50/80 rounded-lg px-1"
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-slate-100 text-xs font-bold text-slate-600">
                    {index + 1}
                  </span>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-slate-900">
                      {product.canonicalName}
                    </p>
                    <p className="flex items-center gap-1.5 text-xs text-slate-500">
                      <span>
                        {product.purchaseCount === 1
                          ? "1 compra"
                          : `${product.purchaseCount} compras`}
                      </span>
                      {product.lastSupermarket && (
                        <>
                          <span>•</span>
                          <span className="inline-flex items-center gap-1 truncate">
                            <Store className="h-3 w-3 shrink-0" aria-hidden="true" />
                            {product.lastSupermarket}
                          </span>
                        </>
                      )}
                    </p>
                  </div>
                </div>

                <div className="shrink-0 text-right">
                  {activeTab === "expensive" ? (
                    <>
                      <p className="text-sm font-bold text-slate-900">
                        {formatBRL(product.maxUnitPrice)}
                        <span className="text-[11px] font-medium text-slate-500">
                          /{product.normalizedUnit}
                        </span>
                      </p>
                      <p className="text-[11px] text-slate-500">
                        Último: {formatBRL(product.lastUnitPrice)}
                      </p>
                    </>
                  ) : (
                    <>
                      <p className="text-sm font-bold text-emerald-700">
                        {formatBRL(product.totalSpent)}
                      </p>
                      <p className="text-[11px] text-slate-500">
                        {formatBRL(product.lastUnitPrice)}/{product.normalizedUnit}
                      </p>
                    </>
                  )}
                </div>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
