"use client";

import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Cell } from "recharts";
import type { TopProduct } from "@/lib/types";
import { formatCurrency } from "@/lib/currency";
import { CHART_TEAL, CHART_GRID, CHART_TEXT_MUTED } from "@/lib/chartColors";
import ChartCard from "./ChartCard";

/** Magnitude comparison across named products - per the dataviz skill this
 * is a sequential/single-hue job ("which product made the most"), not
 * identity, even though each bar is a different product: the products
 * aren't being told apart from each other by color, they're already
 * labeled on the axis. One hue, sorted descending, no legend needed. */
export default function TopProductsChart({ data }: { data: TopProduct[] }) {
  const isEmpty = data.length === 0;
  // Longest name truncated for axis width - full name still available via
  // tooltip and the table view.
  const chartData = data.map((d) => ({
    ...d,
    shortName: d.name.length > 22 ? `${d.name.slice(0, 21)}…` : d.name,
  }));

  return (
    <ChartCard
      title="Top products by revenue"
      subtitle="Best sellers for the selected range"
      isEmpty={isEmpty}
      chart={
        <div style={{ height: Math.max(160, chartData.length * 36) }} className="w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart
              data={chartData}
              layout="vertical"
              margin={{ top: 4, right: 24, left: 0, bottom: 4 }}
              barCategoryGap={10}
            >
              <CartesianGrid stroke={CHART_GRID} horizontal={false} />
              <XAxis
                type="number"
                tick={{ fontSize: 11, fill: CHART_TEXT_MUTED }}
                tickFormatter={(v: number) => formatCurrency(v)}
                axisLine={false}
                tickLine={false}
              />
              <YAxis
                type="category"
                dataKey="shortName"
                tick={{ fontSize: 12, fill: CHART_TEXT_MUTED }}
                axisLine={false}
                tickLine={false}
                width={150}
              />
              <Tooltip
                formatter={(value) => [formatCurrency(Number(value)), "Revenue"]}
                labelFormatter={(_label, payload) => payload?.[0]?.payload?.name ?? ""}
                contentStyle={{ fontSize: 12, borderRadius: 8, borderColor: CHART_GRID }}
              />
              <Bar dataKey="revenue" fill={CHART_TEAL} radius={[0, 4, 4, 0]} maxBarSize={24}>
                {chartData.map((d) => (
                  <Cell key={d.productId} fill={CHART_TEAL} />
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
              <th className="px-3 py-2">Product</th>
              <th className="px-3 py-2 text-right">Revenue</th>
              <th className="px-3 py-2 text-right">Units sold</th>
            </tr>
          </thead>
          <tbody>
            {data.map((d, i) => (
              <tr key={d.productId} className={i % 2 === 1 ? "bg-light-grey/60" : "bg-white"}>
                <td className="px-3 py-1.5 text-dark-text">{d.name}</td>
                <td className="px-3 py-1.5 text-right text-dark-text">{formatCurrency(d.revenue)}</td>
                <td className="px-3 py-1.5 text-right text-muted-text">{d.quantitySold}</td>
              </tr>
            ))}
          </tbody>
        </table>
      }
    />
  );
}
