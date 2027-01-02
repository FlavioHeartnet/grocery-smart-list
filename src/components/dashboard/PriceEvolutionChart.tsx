"use client";

import React, { useEffect, useMemo, useState } from "react";
import { Loader2 } from "lucide-react";
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { CHART } from "@/components/dashboard/chartTheme";
import { Price } from "@/components/ui/Price";
import {
  buildPriceEvolutionSeries,
  type PriceEvolutionPoint,
} from "@/lib/analytics/dashboardMetrics";
import { formatPricePerUnit, formatUnit } from "@/lib/format";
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

/** Below this spread (R$), whole-real axis ticks would repeat the same label. */
const CENTS_AXIS_SPREAD = 8;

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
    <div className="rounded-md border border-slate-900 bg-white px-3 py-2 text-sm">
      <p>{point.label}</p>
      <p className="font-bold">
        {formatPricePerUnit(point.normalizedUnitPrice, normalizedUnit)}
      </p>
      {point.brand && <p className="text-slate-500">{point.brand}</p>}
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

  const unit = series.normalizedUnit;
  const change = series.percentChange;
  const needsCents =
    (series.maxPrice ?? 0) - (series.minPrice ?? 0) < CENTS_AXIS_SPREAD;

  return (
    <section aria-label="Evolução de preços" className="space-y-4">
      <h2 className="title-lg">Evolução de preços</h2>

      <div>
        <label htmlFor="price-evolution-product" className="label">
          Selecionar produto
        </label>
        <select
          id="price-evolution-product"
          value={selectedProductKey}
          onChange={(e) => onSelectProduct(e.target.value)}
          className="field"
        >
          {products.map((product) => (
            <option key={product.canonicalKey} value={product.canonicalKey}>
              {product.canonicalName} ({product.purchaseCount}x)
            </option>
          ))}
        </select>
      </div>

      {series.availableBrands.length > 1 && (
        <div
          role="group"
          aria-label="Filtrar por marca"
          className="flex flex-wrap gap-2"
        >
          {["all", ...series.availableBrands].map((brand) => (
            <button
              key={brand}
              type="button"
              aria-pressed={brandFilter.toLowerCase() === brand.toLowerCase()}
              onClick={() => setBrandFilter(brand)}
              className="choice"
            >
              {brand === "all" ? "Todas" : brand}
            </button>
          ))}
        </div>
      )}

      {isLoading ? (
        <div className="flex h-48 items-center justify-center gap-2">
          <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
          Carregando histórico de preços...
        </div>
      ) : series.latestPrice === null ? (
        <p>Nenhum registro de preço encontrado para este filtro.</p>
      ) : (
        <>
          <div>
            <div className="flex items-end gap-1.5">
              <Price value={series.latestPrice} className="text-[2.75rem]" />
              <span className="meta">/{formatUnit(unit)} na última compra</span>
            </div>
            {change !== null && (
              <p className="mt-1">
                <span
                  className={`font-bold ${
                    change > 0
                      ? "text-rose-700"
                      : change < 0
                        ? "text-emerald-700"
                        : ""
                  }`}
                >
                  {formatPercentPTBR(change)}
                </span>{" "}
                desde {series.points[0].label}
              </p>
            )}
            <p className="meta mt-1 tabular-nums">
              Menor {formatBRL(series.minPrice ?? 0)}, maior{" "}
              {formatBRL(series.maxPrice ?? 0)}
              {series.hasMixedUnits
                ? `. Mostra só as compras em R$/${formatUnit(unit)}`
                : ""}
            </p>
          </div>

          <div className="h-48 w-full min-w-0">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart
                data={series.points}
                margin={{ top: 10, right: 12, left: 0, bottom: 0 }}
              >
                <CartesianGrid vertical={false} stroke={CHART.grid} />
                <XAxis
                  dataKey="label"
                  tickFormatter={(value: string) => value.slice(0, 5)}
                  tick={CHART.tick}
                  axisLine={false}
                  tickLine={false}
                />
                <YAxis
                  domain={["auto", "auto"]}
                  tickFormatter={(value: number) =>
                    value.toFixed(needsCents ? 2 : 0).replace(".", ",")
                  }
                  tick={CHART.tick}
                  axisLine={false}
                  tickLine={false}
                  width={46}
                />
                <Tooltip content={<PriceTooltip normalizedUnit={unit} />} />
                <Line
                  type="linear"
                  dataKey="normalizedUnitPrice"
                  name={`Preço (/${formatUnit(unit)})`}
                  stroke={CHART.mark}
                  strokeWidth={2.5}
                  isAnimationActive={false}
                  dot={{ r: 4, fill: CHART.mark, strokeWidth: 2, stroke: "#fff" }}
                  activeDot={{ r: 6, fill: CHART.markStrong }}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>

          <ul className="ruled">
            {[...series.points]
              .reverse()
              .slice(0, 5)
              .map((point, index) => (
                <li
                  key={`${point.date}-${index}`}
                  className="flex items-center justify-between gap-3 py-2.5"
                >
                  <div className="min-w-0">
                    <p className="truncate font-semibold">
                      {point.supermarketName || "Mercado não informado"}
                    </p>
                    <p className="meta truncate">
                      {point.label}, {point.brand || point.itemName}
                    </p>
                  </div>
                  <span className="shrink-0 font-bold tabular-nums">
                    {formatPricePerUnit(point.normalizedUnitPrice, unit)}
                  </span>
                </li>
              ))}
          </ul>
        </>
      )}
    </section>
  );
}
