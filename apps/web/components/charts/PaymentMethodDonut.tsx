"use client";

import { ResponsiveContainer, PieChart, Pie, Cell, Tooltip } from "recharts";
import { formatCurrency } from "@/lib/currency";
import { PAYMENT_METHOD_COLORS, CHART_TEXT_PRIMARY } from "@/lib/chartColors";
import ChartCard from "./ChartCard";

const PAYMENT_LABELS: Record<string, string> = {
  CASH: "Cash",
  CARD: "Card",
  BANK: "Bank",
  CREDIT: "Credit",
};

/** Part-to-whole across a fixed, small set of payment methods - the one
 * chart in this dashboard where series identity (not magnitude) is the
 * job, so it's the only one using the categorical palette. Two of the four
 * slots (aqua, yellow) sit below 3:1 contrast on white by design (see
 * lib/chartColors.ts) - the always-visible legend with direct value labels
 * is the required relief, never color alone. */
export default function PaymentMethodDonut({
  byPaymentMethod,
}: {
  byPaymentMethod: Record<string, number>;
}) {
  const entries = Object.entries(byPaymentMethod).filter(([, v]) => v > 0);
  const total = entries.reduce((sum, [, v]) => sum + v, 0);
  const isEmpty = entries.length === 0;

  const data = entries
    .sort((a, b) => b[1] - a[1])
    .map(([method, value]) => ({
      method,
      label: PAYMENT_LABELS[method] ?? method,
      value,
      color: PAYMENT_METHOD_COLORS[method] ?? PAYMENT_METHOD_COLORS.CREDIT,
    }));

  return (
    <ChartCard
      title="Sales by payment method"
      subtitle="Share of revenue for the selected range"
      isEmpty={isEmpty}
      chart={
        <div className="flex items-center gap-4">
          <div className="h-52 w-52 shrink-0">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={data}
                  dataKey="value"
                  nameKey="label"
                  innerRadius="60%"
                  outerRadius="90%"
                  paddingAngle={2}
                  stroke="#fff"
                  strokeWidth={2}
                >
                  {data.map((d) => (
                    <Cell key={d.method} fill={d.color} />
                  ))}
                </Pie>
                <Tooltip
                  formatter={(value, _name, entry) => {
                    const n = Number(value);
                    return [
                      `${formatCurrency(n)} (${((n / total) * 100).toFixed(0)}%)`,
                      (entry.payload as { label?: string })?.label ?? "",
                    ];
                  }}
                  contentStyle={{ fontSize: 12, borderRadius: 8 }}
                />
              </PieChart>
            </ResponsiveContainer>
          </div>
          {/* Legend, always present for >=2 series, with direct value labels -
              the required relief for the two sub-3:1-contrast slots. */}
          <div className="flex flex-1 flex-col gap-2">
            {data.map((d) => (
              <div key={d.method} className="flex items-center justify-between gap-2 text-sm">
                <span className="flex items-center gap-2">
                  <span
                    className="h-2.5 w-2.5 shrink-0 rounded-full"
                    style={{ backgroundColor: d.color }}
                  />
                  <span style={{ color: CHART_TEXT_PRIMARY }}>{d.label}</span>
                </span>
                <span className="text-muted-text">
                  {formatCurrency(d.value)} · {((d.value / total) * 100).toFixed(0)}%
                </span>
              </div>
            ))}
          </div>
        </div>
      }
      table={
        <table className="w-full text-left text-sm">
          <thead className="bg-light-grey text-xs uppercase tracking-wide text-muted-text">
            <tr>
              <th className="px-3 py-2">Method</th>
              <th className="px-3 py-2 text-right">Revenue</th>
              <th className="px-3 py-2 text-right">Share</th>
            </tr>
          </thead>
          <tbody>
            {data.map((d, i) => (
              <tr key={d.method} className={i % 2 === 1 ? "bg-light-grey/60" : "bg-white"}>
                <td className="px-3 py-1.5 text-dark-text">{d.label}</td>
                <td className="px-3 py-1.5 text-right text-dark-text">{formatCurrency(d.value)}</td>
                <td className="px-3 py-1.5 text-right text-muted-text">
                  {((d.value / total) * 100).toFixed(0)}%
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      }
    />
  );
}
