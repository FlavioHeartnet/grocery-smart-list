"use client";

import React from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { CHART } from "@/components/dashboard/chartTheme";
import type { SpendingByDayPoint } from "@/lib/analytics/dashboardMetrics";
import { formatItemCount } from "@/lib/format";
import { formatBRL } from "@/lib/normalization";

interface SpendingByDayChartProps {
  data: SpendingByDayPoint[];
}

interface CustomTooltipProps {
  active?: boolean;
  payload?: Array<{ payload: SpendingByDayPoint }>;
}

function formatMarkets(point: SpendingByDayPoint): string {
  return point.supermarkets.length > 0
    ? point.supermarkets.join(", ")
    : "Mercado não informado";
}

function SpendingTooltip({ active, payload }: CustomTooltipProps) {
  if (!active || !payload || payload.length === 0) {
    return null;
  }

  const point = payload[0].payload;

  return (
    <div className="rounded-xl bg-white px-3 py-2 text-sm shadow-card">
      <p>{point.label}</p>
      <p className="font-bold">{formatBRL(point.totalAmount)}</p>
      <p className="text-slate-500">{formatMarkets(point)}</p>
      <p className="text-slate-500">
        {point.tripCount === 1 ? "1 compra" : `${point.tripCount} compras`},{" "}
        {formatItemCount(point.itemCount)}
      </p>
    </div>
  );
}

export function SpendingByDayChart({ data }: SpendingByDayChartProps) {
  // Five digits need more room than the usual three or four.
  const axisWidth = data.some((day) => day.totalAmount >= 9000) ? 54 : 40;
  const recentDays = [...data].reverse().slice(0, 4);

  return (
    <section aria-label="Gastos por dia de compra" className="card p-5">
      <h2 className="title-md mb-4">Gastos por dia de compra</h2>

      {data.length === 0 ? (
        <p>Nenhum gasto registrado ainda.</p>
      ) : (
        <>
          <div className="h-48 w-full min-w-0">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={data}
                margin={{ top: 8, right: 0, left: 0, bottom: 0 }}
              >
                <CartesianGrid vertical={false} stroke={CHART.grid} />
                <XAxis
                  dataKey="label"
                  tickFormatter={(value: string) => value.slice(0, 5)}
                  tick={CHART.tick}
                  axisLine={CHART.axis}
                  tickLine={false}
                />
                <YAxis
                  tickFormatter={(value: number) => String(Math.round(value))}
                  tick={CHART.tick}
                  axisLine={false}
                  tickLine={false}
                  width={axisWidth}
                />
                <Tooltip
                  content={<SpendingTooltip />}
                  cursor={{ fill: CHART.cursor }}
                />
                <Bar
                  dataKey="totalAmount"
                  name="Total gasto"
                  fill={CHART.bar}
                  stroke={CHART.barEdge}
                  strokeWidth={1.5}
                  radius={[8, 8, 0, 0]}
                  maxBarSize={36}
                  isAnimationActive={false}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>

          <ul className="ruled mt-3">
            {recentDays.map((day) => (
              <li
                key={day.dateKey}
                className="flex items-center justify-between gap-3 py-2.5"
              >
                <div className="min-w-0">
                  <p className="truncate font-semibold">{formatMarkets(day)}</p>
                  <p className="meta">{day.label}</p>
                </div>
                <span className="shrink-0 font-semibold">
                  {formatBRL(day.totalAmount)}
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
