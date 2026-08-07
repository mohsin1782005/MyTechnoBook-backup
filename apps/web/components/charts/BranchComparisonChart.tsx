"use client";

import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Cell } from "recharts";
import type { BranchRevenue } from "@/lib/types";
import { formatCurrency } from "@/lib/currency";
import { CHART_TEAL, CHART_GRID, CHART_TEXT_MUTED } from "@/lib/chartColors";
import ChartCard from "./ChartCard";

/** ADMIN-only: magnitude comparison across branches - same reasoning as
 * TopProductsChart (each bar is already named on the axis, so this is a
 * "which is bigger" job, not identity). Single hue, sorted descending.
 * A flagship client can run up to ~10 branches; a categorical palette
 * would hit the skill's series cap well before that, which sequential
 * never does - one more reason magnitude framing is the right call here,
 * not just the "correct" one per the form table. */
export default function BranchComparisonChart({ data }: { data: BranchRevenue[] }) {
  const isEmpty = data.length === 0;

  return (
    <ChartCard
      title="Revenue by branch"
      subtitle="Every branch, selected range"
      isEmpty={isEmpty}
      chart={
        <div className="h-64 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data} margin={{ top: 8, right: 12, left: 0, bottom: 4 }} barCategoryGap={16}>
              <CartesianGrid stroke={CHART_GRID} vertical={false} />
              <XAxis
                dataKey="name"
                tick={{ fontSize: 11, fill: CHART_TEXT_MUTED }}
                axisLine={{ stroke: CHART_GRID }}
                tickLine={false}
                interval={0}
                angle={data.length > 5 ? -30 : 0}
                textAnchor={data.length > 5 ? "end" : "middle"}
                height={data.length > 5 ? 50 : 30}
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
                contentStyle={{ fontSize: 12, borderRadius: 8, borderColor: CHART_GRID }}
              />
              <Bar dataKey="revenue" fill={CHART_TEAL} radius={[4, 4, 0, 0]} maxBarSize={48}>
                {data.map((d) => (
                  <Cell key={d.branchId} fill={CHART_TEAL} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      }
      table={
        <table className="w-full text-left text-sm">
          <thead className="bg-light-grey text-xs uppercase tracking-wide text-muted-text">
            <tr>
              <th className="px-3 py-2">Branch</th>
              <th className="px-3 py-2 text-right">Revenue</th>
              <th className="px-3 py-2 text-right">Orders</th>
            </tr>
          </thead>
          <tbody>
            {data.map((d, i) => (
              <tr key={d.branchId} className={i % 2 === 1 ? "bg-light-grey/60" : "bg-white"}>
                <td className="px-3 py-1.5 text-dark-text">{d.name}</td>
                <td className="px-3 py-1.5 text-right text-dark-text">{formatCurrency(d.revenue)}</td>
                <td className="px-3 py-1.5 text-right text-muted-text">{d.transactionCount}</td>
              </tr>
            ))}
          </tbody>
        </table>
      }
    />
  );
}
