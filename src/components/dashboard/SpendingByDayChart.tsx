"use client";

import React from "react";
import { CalendarDays } from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { SpendingByDayPoint } from "@/lib/analytics/dashboardMetrics";
import { formatBRL } from "@/lib/normalization";

interface SpendingByDayChartProps {
  data: SpendingByDayPoint[];
}

interface CustomTooltipProps {
  active?: boolean;
  payload?: Array<{ payload: SpendingByDayPoint }>;
}

function SpendingTooltip({ active, payload }: CustomTooltipProps) {
  if (!active || !payload || payload.length === 0) {
    return null;
  }

  const point = payload[0].payload;
  const marketsText =
    point.supermarkets.length > 0
      ? point.supermarkets.join(", ")
      : "Mercado não informado";

  return (
    <div className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs shadow-md">
      <p className="font-bold text-slate-900">{point.label}</p>
      <p className="mt-0.5 font-semibold text-emerald-700">
        {formatBRL(point.totalAmount)}
      </p>
      <p className="mt-0.5 text-slate-500">{marketsText}</p>
      <p className="text-[11px] text-slate-400">
        {point.tripCount === 1 ? "1 compra" : `${point.tripCount} compras`} •{" "}
        {point.itemCount === 1 ? "1 item" : `${point.itemCount} itens`}
      </p>
    </div>
  );
}

export function SpendingByDayChart({ data }: SpendingByDayChartProps) {
  const recentDays = [...data].reverse().slice(0, 4);

  return (
    <section
      aria-label="Gastos por dia de compra"
      className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs space-y-3"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
            <CalendarDays className="h-4 w-4" aria-hidden="true" />
          </div>
          <div>
            <h2 className="text-sm font-bold text-slate-900">
              Gastos por dia de compra
            </h2>
            <p className="text-xs text-slate-500">
              Total acumulado em cada dia com compra finalizada
            </p>
          </div>
        </div>
      </div>

      {data.length === 0 ? (
        <p className="rounded-xl bg-slate-50 p-4 text-center text-xs text-slate-500">
          Nenhum gasto registrado ainda.
        </p>
      ) : (
        <>
          <div className="min-w-0 h-56 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={data}
                margin={{ top: 8, right: 8, left: -12, bottom: 0 }}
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
                  tickFormatter={(value: number) => `R$${Math.round(value)}`}
                  tick={{ fontSize: 11, fill: "#64748b" }}
                  axisLine={false}
                  tickLine={false}
                  width={56}
                />
                <Tooltip
                  content={<SpendingTooltip />}
                  cursor={{ fill: "#f1f5f9" }}
                />
                <Bar
                  dataKey="totalAmount"
                  name="Total gasto"
                  fill="#059669"
                  radius={[6, 6, 0, 0]}
                  maxBarSize={42}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>

          <ul className="divide-y divide-slate-100 border-t border-slate-100 pt-2">
            {recentDays.map((day) => (
              <li
                key={day.dateKey}
                className="flex items-center justify-between gap-2 py-2 text-xs"
              >
                <div className="min-w-0">
                  <p className="font-semibold text-slate-800">{day.label}</p>
                  <p className="truncate text-slate-500">
                    {day.supermarkets.length > 0
                      ? day.supermarkets.join(", ")
                      : "Mercado não informado"}
                  </p>
                </div>
                <span className="shrink-0 font-bold text-slate-900">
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
