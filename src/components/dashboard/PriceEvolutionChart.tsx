"use client";

import React, { useEffect, useMemo, useState } from "react";
import { Loader2, TrendingDown, TrendingUp } from "lucide-react";
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  buildPriceEvolutionSeries,
  type PriceEvolutionPoint,
} from "@/lib/analytics/dashboardMetrics";
import { formatBRL } from "@/lib/normalization";
import type {
  NormalizedUnit,
  PriceHistoryEntry,
  ProductSummary,
} from "@/types/grocery";

interface PriceEvolutionChartProps {
  products: ProductSummary[];
  selectedProductKey: string;
  onSelectProduct: (canonicalKey: string) => void;
  entries: PriceHistoryEntry[];
  isLoading?: boolean;
}

function formatUnitSuffix(unit: NormalizedUnit): string {
  return `/${unit}`;
}

function formatPercentPTBR(value: number): string {
  const sign = value > 0 ? "+" : "";
  return `${sign}${value.toFixed(1).replace(".", ",")}%`;
}

interface CustomTooltipProps {
  active?: boolean;
  payload?: Array<{ payload: PriceEvolutionPoint }>;
  normalizedUnit: NormalizedUnit;
}

function PriceTooltip({ active, payload, normalizedUnit }: CustomTooltipProps) {
  if (!active || !payload || payload.length === 0) {
    return null;
  }

  const point = payload[0].payload;

  return (
    <div className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs shadow-md">
      <p className="font-bold text-slate-900">{point.label}</p>
      <p className="mt-0.5 font-semibold text-emerald-700">
        {formatBRL(point.normalizedUnitPrice)}
        {formatUnitSuffix(normalizedUnit)}
      </p>
      {point.brand && (
        <p className="mt-0.5 text-slate-600">Marca: {point.brand}</p>
      )}
      {point.supermarketName && (
        <p className="text-slate-500">{point.supermarketName}</p>
      )}
    </div>
  );
}

export function PriceEvolutionChart({
  products,
  selectedProductKey,
  onSelectProduct,
  entries,
  isLoading = false,
}: PriceEvolutionChartProps) {
  const [brandFilter, setBrandFilter] = useState<string>("all");

  useEffect(() => {
    setBrandFilter("all");
  }, [selectedProductKey]);

  const series = useMemo(
    () => buildPriceEvolutionSeries(entries, brandFilter),
    [entries, brandFilter]
  );

  const quickProducts = useMemo(() => {
    return [...products]
      .sort((a, b) => {
        if (b.purchaseCount !== a.purchaseCount) {
          return b.purchaseCount - a.purchaseCount;
        }
        return b.totalSpent - a.totalSpent;
      })
      .slice(0, 5);
  }, [products]);

  const unitSuffix = formatUnitSuffix(series.normalizedUnit);

  return (
    <section
      aria-label="Evolução de preços"
      className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs space-y-4"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
            <TrendingUp className="h-4 w-4" aria-hidden="true" />
          </div>
          <div>
            <h2 className="text-sm font-bold text-slate-900">
              Evolução de Preços
            </h2>
            <p className="text-xs text-slate-500">
              Compare o preço normalizado ({`R$${unitSuffix}`}) ao longo do tempo
              {series.hasMixedUnits
                ? ` · exibindo apenas compras em R$${unitSuffix}`
                : ""}
            </p>
          </div>
        </div>

        {series.percentChange !== null && (
          <span
            className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-xs font-bold ${
              series.percentChange > 0
                ? "bg-rose-50 text-rose-700"
                : series.percentChange < 0
                  ? "bg-emerald-50 text-emerald-700"
                  : "bg-slate-100 text-slate-600"
            }`}
          >
            {series.percentChange > 0 ? (
              <TrendingUp className="h-3.5 w-3.5" aria-hidden="true" />
            ) : series.percentChange < 0 ? (
              <TrendingDown className="h-3.5 w-3.5" aria-hidden="true" />
            ) : null}
            {formatPercentPTBR(series.percentChange)}
          </span>
        )}
      </div>

      {/* Product Selector */}
      <div className="space-y-2">
        <label
          htmlFor="price-evolution-product"
          className="block text-xs font-semibold text-slate-600"
        >
          Selecionar produto
        </label>
        <select
          id="price-evolution-product"
          aria-label="Selecionar produto"
          value={selectedProductKey}
          onChange={(e) => onSelectProduct(e.target.value)}
          className="min-h-11 w-full rounded-xl border border-slate-300 bg-slate-50/70 px-3 text-sm font-medium text-slate-900 focus:border-emerald-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
        >
          {products.map((product) => (
            <option key={product.canonicalKey} value={product.canonicalKey}>
              {product.canonicalName} ({product.purchaseCount}x)
            </option>
          ))}
        </select>

        {quickProducts.length > 1 && (
          <div className="flex flex-wrap gap-1.5">
            {quickProducts.map((product) => {
              const active = product.canonicalKey === selectedProductKey;
              return (
                <button
                  key={product.canonicalKey}
                  type="button"
                  onClick={() => onSelectProduct(product.canonicalKey)}
                  className={`rounded-full border px-2.5 py-1 text-xs font-semibold transition ${
                    active
                      ? "border-emerald-600 bg-emerald-600 text-white"
                      : "border-slate-200 bg-slate-50 text-slate-700 hover:border-emerald-300 hover:bg-emerald-50"
                  }`}
                >
                  {product.canonicalName}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Optional Brand Filter Pills */}
      {series.availableBrands.length > 1 && (
        <div className="space-y-1.5">
          <p className="text-xs font-medium text-slate-500">Filtrar por marca</p>
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => setBrandFilter("all")}
              className={`rounded-full border px-3 py-1 text-xs font-semibold transition ${
                brandFilter === "all"
                  ? "border-slate-900 bg-slate-900 text-white"
                  : "border-slate-200 bg-white text-slate-600 hover:border-slate-300"
              }`}
            >
              Todas
            </button>
            {series.availableBrands.map((brand) => {
              const active = brandFilter.toLowerCase() === brand.toLowerCase();
              return (
                <button
                  key={brand}
                  type="button"
                  onClick={() => setBrandFilter(brand)}
                  className={`rounded-full border px-3 py-1 text-xs font-semibold transition ${
                    active
                      ? "border-slate-900 bg-slate-900 text-white"
                      : "border-slate-200 bg-white text-slate-600 hover:border-slate-300"
                  }`}
                >
                  {brand}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Price Summary Strip */}
      {series.points.length > 0 && (
        <div className="grid grid-cols-3 gap-2">
          <div className="rounded-xl bg-slate-50 p-2.5">
            <p className="text-[11px] font-medium text-slate-500">Menor preço</p>
            <p className="mt-0.5 text-sm font-bold text-emerald-700">
              {series.minPrice !== null ? formatBRL(series.minPrice) : "—"}
              <span className="text-[11px] font-medium text-slate-500">
                {unitSuffix}
              </span>
            </p>
          </div>
          <div className="rounded-xl bg-slate-50 p-2.5">
            <p className="text-[11px] font-medium text-slate-500">Maior preço</p>
            <p className="mt-0.5 text-sm font-bold text-rose-700">
              {series.maxPrice !== null ? formatBRL(series.maxPrice) : "—"}
              <span className="text-[11px] font-medium text-slate-500">
                {unitSuffix}
              </span>
            </p>
          </div>
          <div className="rounded-xl bg-slate-50 p-2.5">
            <p className="text-[11px] font-medium text-slate-500">Último preço</p>
            <p className="mt-0.5 text-sm font-bold text-slate-900">
              {series.latestPrice !== null ? formatBRL(series.latestPrice) : "—"}
              <span className="text-[11px] font-medium text-slate-500">
                {unitSuffix}
              </span>
            </p>
          </div>
        </div>
      )}

      {/* Line Chart */}
      {isLoading ? (
        <div className="flex h-56 items-center justify-center gap-2 rounded-xl bg-slate-50 text-xs text-slate-500">
          <Loader2 className="h-4 w-4 animate-spin text-emerald-600" />
          Carregando histórico de preços...
        </div>
      ) : series.points.length === 0 ? (
        <p className="rounded-xl bg-slate-50 p-4 text-center text-xs text-slate-500">
          Nenhum registro de preço encontrado para este filtro.
        </p>
      ) : (
        <>
          <div className="min-w-0 h-56 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart
                data={series.points}
                margin={{ top: 10, right: 12, left: -10, bottom: 0 }}
              >
                <CartesianGrid
                  strokeDasharray="3 3"
                  vertical={false}
                  stroke="#e2e8f0"
                />
                <XAxis
                  dataKey="label"
                  tickFormatter={(value: string) => value.slice(0, 5)}
                  tick={{ fontSize: 11, fill: "#64748b" }}
                  axisLine={false}
                  tickLine={false}
                />
                <YAxis
                  domain={["auto", "auto"]}
                  tickFormatter={(value: number) =>
                    `R$${value.toFixed(0)}`
                  }
                  tick={{ fontSize: 11, fill: "#64748b" }}
                  axisLine={false}
                  tickLine={false}
                  width={54}
                />
                <Tooltip
                  content={
                    <PriceTooltip normalizedUnit={series.normalizedUnit} />
                  }
                />
                <Line
                  type="monotone"
                  dataKey="normalizedUnitPrice"
                  name={`Preço (${unitSuffix})`}
                  stroke="#059669"
                  strokeWidth={2.5}
                  dot={{ r: 4, fill: "#059669", strokeWidth: 2, stroke: "#fff" }}
                  activeDot={{ r: 6, fill: "#047857" }}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>

          <ul className="divide-y divide-slate-100 border-t border-slate-100 pt-2">
            {[...series.points]
              .reverse()
              .slice(0, 5)
              .map((point, index) => (
                <li
                  key={`${point.date}-${index}`}
                  className="flex items-center justify-between gap-2 py-2 text-xs"
                >
                  <div className="min-w-0">
                    <p className="font-semibold text-slate-800">
                      {point.label}
                      {point.supermarketName ? ` • ${point.supermarketName}` : ""}
                    </p>
                    <p className="truncate text-slate-500">
                      {point.brand ? `Marca: ${point.brand}` : point.itemName}
                    </p>
                  </div>
                  <span className="shrink-0 font-bold text-slate-900">
                    {formatBRL(point.normalizedUnitPrice)}
                    <span className="text-[11px] font-medium text-slate-500">
                      {unitSuffix}
                    </span>
                  </span>
                </li>
              ))}
          </ul>
        </>
      )}
    </section>
  );
}
