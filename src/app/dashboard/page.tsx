"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  BarChart3,
  Loader2,
  Receipt,
  ShoppingCart,
  Sparkles,
  Wallet,
} from "lucide-react";
import { PriceEvolutionChart } from "@/components/dashboard/PriceEvolutionChart";
import { SpendingByDayChart } from "@/components/dashboard/SpendingByDayChart";
import { TopItemsPanel } from "@/components/dashboard/TopItemsPanel";
import { AppShell } from "@/components/layout/AppShell";
import { useApp } from "@/context/AppContext";
import {
  computeMostRelevantProducts,
  computeSpendingByDay,
  computeSummaryKpis,
  computeTopExpensiveProducts,
} from "@/lib/analytics/dashboardMetrics";
import { formatBRL } from "@/lib/normalization";
import type { PriceHistoryEntry } from "@/types/grocery";

function DashboardContent() {
  const { user, household, trips, products, repository, isDemoMode } = useApp();

  const [selectedProductKey, setSelectedProductKey] = useState<string>("");
  const [priceHistory, setPriceHistory] = useState<PriceHistoryEntry[]>([]);
  const [loadingHistory, setLoadingHistory] = useState<boolean>(false);
  const [seedingDemo, setSeedingDemo] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const kpis = useMemo(() => computeSummaryKpis(trips), [trips]);
  const spendingByDay = useMemo(() => computeSpendingByDay(trips), [trips]);
  const expensiveProducts = useMemo(
    () => computeTopExpensiveProducts(products, 5),
    [products]
  );
  const relevantProducts = useMemo(
    () => computeMostRelevantProducts(products, 5),
    [products]
  );

  // Default to the product with the most purchases (ties broken by totalSpent)
  useEffect(() => {
    if (products.length === 0) {
      setSelectedProductKey("");
      setPriceHistory([]);
      return;
    }

    const exists = products.some((p) => p.canonicalKey === selectedProductKey);
    if (!exists) {
      const defaultKey =
        relevantProducts[0]?.canonicalKey ?? products[0].canonicalKey;
      setSelectedProductKey(defaultKey);
    }
  }, [products, relevantProducts, selectedProductKey]);

  const selectedProduct = useMemo(
    () => products.find((p) => p.canonicalKey === selectedProductKey),
    [products, selectedProductKey]
  );
  const selectedProductSignature = selectedProduct
    ? `${selectedProduct.purchaseCount}:${selectedProduct.totalSpent}:${selectedProduct.lastPurchasedAt}`
    : "";

  // Load price history whenever household, selected product, or product summary metrics change
  useEffect(() => {
    if (!household || !selectedProductKey) {
      setPriceHistory([]);
      return;
    }

    let cancelled = false;
    setLoadingHistory(true);

    repository
      .getProductPriceHistory(household.id, selectedProductKey)
      .then((entries) => {
        if (!cancelled) {
          setPriceHistory(entries);
          setLoadingHistory(false);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          console.error("Failed to load price history:", err);
          setPriceHistory([]);
          setLoadingHistory(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [
    household,
    repository,
    selectedProductKey,
    selectedProductSignature,
    kpis.completedTripCount,
  ]);

  const handleSeedDemo = async () => {
    if (!household || !user || !repository.seedDemoData || seedingDemo) {
      return;
    }
    setSeedingDemo(true);
    setErrorMessage(null);
    try {
      await repository.seedDemoData(household.id, user.uid);
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : "Não foi possível carregar os dados de exemplo."
      );
    } finally {
      setSeedingDemo(false);
    }
  };

  if (kpis.completedTripCount === 0) {
    return (
      <div className="space-y-4">
        <section className="rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-xs space-y-4">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-700">
            <BarChart3 className="h-6 w-6" aria-hidden="true" />
          </div>

          <div className="space-y-1.5">
            <h2 className="text-lg font-bold text-slate-900">
              Seu dashboard está pronto para começar
            </h2>
            <p className="text-sm text-slate-600">
              Assim que você finalizar sua primeira compra, exibiremos aqui o
              histórico de gastos por dia, os itens mais caros e a evolução de
              preços de cada produto.
            </p>
          </div>

          {errorMessage && (
            <p role="alert" className="text-sm font-medium text-rose-600">
              {errorMessage}
            </p>
          )}

          <div className="flex flex-col gap-2.5 pt-1">
            {isDemoMode && repository.seedDemoData && (
              <button
                type="button"
                onClick={() => void handleSeedDemo()}
                disabled={seedingDemo || !household}
                className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 text-sm font-semibold text-white shadow-sm shadow-emerald-600/20 transition hover:bg-emerald-700 active:scale-[0.99] disabled:opacity-60"
              >
                {seedingDemo ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : (
                  <Sparkles className="h-4 w-4" aria-hidden="true" />
                )}
                Carregar dados de exemplo (3 meses)
              </button>
            )}

            <Link
              href="/"
              className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-700 transition hover:bg-slate-50"
            >
              <ShoppingCart className="h-4 w-4" aria-hidden="true" />
              Ir para Compras
            </Link>
          </div>
        </section>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* KPI Cards */}
      <section
        aria-label="Resumo financeiro"
        className="grid grid-cols-2 gap-2.5 sm:grid-cols-3"
      >
        <div className="col-span-2 rounded-2xl border border-slate-200 bg-white p-3.5 shadow-xs sm:col-span-1">
          <div className="flex items-center gap-1.5 text-slate-500">
            <Wallet className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
            <span className="text-[11px] font-semibold">Total gasto</span>
          </div>
          <p className="mt-1.5 text-xl font-bold tabular-nums text-slate-900 sm:text-base">
            {formatBRL(kpis.totalSpent)}
          </p>
          {kpis.currentMonthSpent > 0 && (
            <p className="mt-0.5 text-xs font-medium tabular-nums text-emerald-700 sm:text-[10px]">
              Mês: {formatBRL(kpis.currentMonthSpent)}
            </p>
          )}
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-xs">
          <div className="flex items-center gap-1.5 text-slate-500">
            <ShoppingCart
              className="h-3.5 w-3.5 text-emerald-600"
              aria-hidden="true"
            />
            <span className="text-[11px] font-semibold">Compras finalizadas</span>
          </div>
          <p className="mt-1.5 text-base font-bold text-slate-900">
            {kpis.completedTripCount}
          </p>
          <p className="mt-0.5 text-[10px] font-medium text-slate-500">
            {products.length}{" "}
            {products.length === 1 ? "produto" : "produtos"}
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-xs">
          <div className="flex items-center gap-1.5 text-slate-500">
            <Receipt className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
            <span className="text-[11px] font-semibold">Ticket médio</span>
          </div>
          <p className="mt-1.5 truncate text-base font-bold text-slate-900">
            {formatBRL(kpis.averageTicket)}
          </p>
          <p className="mt-0.5 text-[10px] font-medium text-slate-500">
            por compra
          </p>
        </div>
      </section>

      {/* Spending by Day Chart */}
      <SpendingByDayChart data={spendingByDay} />

      {/* Price Evolution Chart */}
      {products.length > 0 && (
        <PriceEvolutionChart
          products={products}
          selectedProductKey={selectedProductKey}
          onSelectProduct={setSelectedProductKey}
          entries={priceHistory}
          isLoading={loadingHistory}
        />
      )}

      {/* Top Expensive / Most Relevant Items */}
      <TopItemsPanel
        expensiveProducts={expensiveProducts}
        relevantProducts={relevantProducts}
        onSelectProduct={setSelectedProductKey}
      />
    </div>
  );
}

export default function DashboardPage() {
  return (
    <AppShell title="Dashboard">
      <DashboardContent />
    </AppShell>
  );
}
