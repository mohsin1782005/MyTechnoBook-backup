"use client";

import {
  ResponsiveContainer,
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
} from "recharts";
import type { RevenueTrendPoint } from "@/lib/types";
import { formatCurrency } from "@/lib/currency";
import { CHART_TEAL, CHART_GRID, CHART_TEXT_MUTED } from "@/lib/chartColors";
import ChartCard from "./ChartCard";

/** Single series, line for trend-over-time - the dataviz skill's default
 * form for this job. One hue, no legend box needed (title already names
 * what's plotted). */
export default function RevenueTrendChart({ data }: { data: RevenueTrendPoint[] }) {
  const isEmpty = data.length === 0 || data.every((d) => d.revenue === 0);

  return (
    <ChartCard
      title="Revenue trend"
      subtitle="Daily revenue for the selected range"
      isEmpty={isEmpty}
      chart={
        <div className="h-64 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={data} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
              <CartesianGrid stroke={CHART_GRID} vertical={false} />
              <XAxis
                dataKey="date"
                tick={{ fontSize: 11, fill: CHART_TEXT_MUTED }}
                tickFormatter={(d: string) => new Date(d).toLocaleDateString(undefined, { month: "short", day: "numeric" })}
                axisLine={{ stroke: CHART_GRID }}
                tickLine={false}
              />
              <YAxis
                tick={{ fontSize: 11, fill: CHART_TEXT_MUTED }}
                tickFormatter={(v: number) => formatCurrency(v)}
                axisLine={false}
                tickLine={false}
                width={70}
              />
              <Tooltip
                formatter={(value) => [formatCurrency(Number(value)), "Revenue"]}
                labelFormatter={(d) => (d ? new Date(String(d)).toLocaleDateString() : "")}
                contentStyle={{ fontSize: 12, borderRadius: 8, borderColor: CHART_GRID }}
              />
              <Line
                type="monotone"
                dataKey="revenue"
                stroke={CHART_TEAL}
                strokeWidth={2}
                dot={{ r: 3, fill: CHART_TEAL, strokeWidth: 0 }}
                activeDot={{ r: 5, fill: CHART_TEAL, stroke: "#fff", strokeWidth: 2 }}
              />
            </LineChart>
          </ResponsiveContainer>
        </div>
      }
      table={
        <div className="max-h-64 overflow-y-auto">
          <table className="w-full text-left text-sm">
            <thead className="sticky top-0 bg-light-grey text-xs uppercase tracking-wide text-muted-text">
              <tr>
                <th className="px-3 py-2">Date</th>
                <th className="px-3 py-2 text-right">Revenue</th>
                <th className="px-3 py-2 text-right">Orders</th>
              </tr>
            </thead>
            <tbody>
              {data.map((d, i) => (
                <tr key={d.date} className={i % 2 === 1 ? "bg-light-grey/60" : "bg-white"}>
                  <td className="px-3 py-1.5 text-dark-text">
                    {new Date(d.date).toLocaleDateString()}
                  </td>
                  <td className="px-3 py-1.5 text-right text-dark-text">{formatCurrency(d.revenue)}</td>
                  <td className="px-3 py-1.5 text-right text-muted-text">{d.transactionCount}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      }
    />
  );
}
