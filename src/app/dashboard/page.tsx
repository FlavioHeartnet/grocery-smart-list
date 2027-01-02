"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { ChartNoAxesColumn, Loader2 } from "lucide-react";
import { PriceEvolutionChart } from "@/components/dashboard/PriceEvolutionChart";
import { SpendingByDayChart } from "@/components/dashboard/SpendingByDayChart";
import { TopItemsPanel } from "@/components/dashboard/TopItemsPanel";
import { AppShell } from "@/components/layout/AppShell";
import { Price } from "@/components/ui/Price";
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

  const priceChartRef = useRef<HTMLDivElement | null>(null);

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

  // The ranking sits below the chart it controls, so bring the chart into view.
  const handleSelectFromRanking = (canonicalKey: string) => {
    setSelectedProductKey(canonicalKey);
    const reduceMotion = window.matchMedia?.(
      "(prefers-reduced-motion: reduce)"
    ).matches;
    priceChartRef.current?.scrollIntoView?.({
      behavior: reduceMotion ? "auto" : "smooth",
      block: "start",
    });
  };

  if (kpis.completedTripCount === 0) {
    return (
      <section className="card space-y-4 p-6">
        <span className="tile h-14 w-14 bg-amber-400" aria-hidden="true">
          <ChartNoAxesColumn className="h-7 w-7" />
        </span>
        <h2 className="title-lg">Ainda não há compra finalizada</h2>
        <p>
          Depois da primeira, esta tela mostra quanto você gastou por dia e como
          o preço de cada produto mudou.
        </p>

        {errorMessage && (
          <p role="alert" className="note note-error">
            {errorMessage}
          </p>
        )}

        <div className="flex flex-col gap-2">
          <Link href="/" className="btn btn-primary">
            Ir para Compras
          </Link>
          {isDemoMode && repository.seedDemoData && (
            <button
              type="button"
              onClick={() => void handleSeedDemo()}
              disabled={seedingDemo || !household}
              className="btn btn-outline"
            >
              {seedingDemo && (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              )}
              Carregar dados de exemplo (3 meses)
            </button>
          )}
        </div>
      </section>
    );
  }

  return (
    <div className="space-y-5">
      <section aria-label="Resumo financeiro">
        <div className="rounded-[1.25rem] bg-slate-500 p-5 text-white shadow-card">
          <p className="text-sm font-medium">Total gasto</p>
          <Price value={kpis.totalSpent} className="mt-2 text-[2.5rem]" />
        </div>
        <dl className="mt-3 grid grid-cols-2 gap-3">
          {kpis.currentMonthSpent > 0 && (
            <div className="card col-span-2 p-4">
              <dt className="meta">Neste mês</dt>
              <dd className="mt-1 text-lg font-semibold">
                {formatBRL(kpis.currentMonthSpent)}
              </dd>
            </div>
          )}
          <div className="card p-4">
            <dt className="meta">Ticket médio por compra</dt>
            <dd className="mt-1 text-lg font-semibold">
              {formatBRL(kpis.averageTicket)}
            </dd>
          </div>
          <div className="card p-4">
            <dt className="meta">Compras finalizadas</dt>
            <dd className="mt-1 text-lg font-semibold">
              {kpis.completedTripCount}
            </dd>
          </div>
        </dl>
      </section>

      <SpendingByDayChart data={spendingByDay} />

      {products.length > 0 && (
        <div ref={priceChartRef} className="scroll-mt-4">
          <PriceEvolutionChart
            products={products}
            selectedProductKey={selectedProductKey}
            onSelectProduct={setSelectedProductKey}
            entries={priceHistory}
            isLoading={loadingHistory}
          />
        </div>
      )}

      <TopItemsPanel
        expensiveProducts={expensiveProducts}
        relevantProducts={relevantProducts}
        onSelectProduct={handleSelectFromRanking}
      />
    </div>
  );
}

export default function DashboardPage() {
  return (
    <AppShell title="Gastos">
      <DashboardContent />
    </AppShell>
  );
}
