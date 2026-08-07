"use client";

import type { HourlySalesBucket } from "@/lib/types";
import { formatCurrency } from "@/lib/currency";
import ChartCard from "./ChartCard";

/** Magnitude across a grid of hours -> heatmap, sequential/one-hue per the
 * dataviz skill ("compare magnitude" -> "heatmap for a grid" -> "sequential").
 * recharts has no native heatmap, so this is a small hand-built grid. The
 * ramp is built by blending the single validated chart-teal against the
 * white surface at varying opacity rather than hand-picking hex steps -
 * mixing any one color with white at different ratios is monotonic in
 * lightness by construction, which is the only thing a sequential ramp is
 * required to satisfy (no CVD-adjacency check applies to a single hue). */
function formatHour(hour: number) {
  const period = hour < 12 ? "AM" : "PM";
  const h12 = hour % 12 === 0 ? 12 : hour % 12;
  return `${h12}${period}`;
}

export default function HourlySalesHeatmap({ data }: { data: HourlySalesBucket[] }) {
  const max = Math.max(1, ...data.map((d) => d.revenue));
  const isEmpty = data.every((d) => d.revenue === 0);

  return (
    <ChartCard
      title="Sales by hour of day"
      subtitle="Busiest hours across the selected range, for staffing"
      isEmpty={isEmpty}
      chart={
        <div className="flex flex-col gap-1.5">
          <div className="grid grid-cols-12 gap-1.5 sm:grid-cols-24">
            {data.map((d) => {
              const intensity = d.revenue / max;
              // Floor of 0.06 keeps zero-revenue hours faintly visible as a
              // cell (not invisible against the white card), rather than
              // reading as a missing/broken tile.
              const opacity = d.revenue === 0 ? 0.06 : 0.15 + intensity * 0.85;
              return (
                <div
                  key={d.hour}
                  title={`${formatHour(d.hour)}: ${formatCurrency(d.revenue)}, ${d.transactionCount} order${d.transactionCount === 1 ? "" : "s"}`}
                  className="flex aspect-square flex-col items-center justify-center rounded-sm text-[9px] font-medium"
                  style={{
                    backgroundColor: `rgba(0, 147, 159, ${opacity})`,
                    color: intensity > 0.55 ? "#ffffff" : "#64748b",
                  }}
                >
                  {d.hour % 3 === 0 ? formatHour(d.hour) : ""}
                </div>
              );
            })}
          </div>
          <div className="flex items-center justify-end gap-2 pt-1 text-xs text-muted-text">
            <span>Less</span>
            {[0.1, 0.3, 0.55, 0.8, 1].map((o) => (
              <span
                key={o}
                className="h-3 w-3 rounded-sm"
                style={{ backgroundColor: `rgba(0, 147, 159, ${o})` }}
              />
            ))}
            <span>More</span>
          </div>
        </div>
      }
      table={
        <div className="max-h-64 overflow-y-auto">
          <table className="w-full text-left text-sm">
            <thead className="sticky top-0 bg-light-grey text-xs uppercase tracking-wide text-muted-text">
              <tr>
                <th className="px-3 py-2">Hour</th>
                <th className="px-3 py-2 text-right">Revenue</th>
                <th className="px-3 py-2 text-right">Orders</th>
              </tr>
            </thead>
            <tbody>
              {data.map((d, i) => (
                <tr key={d.hour} className={i % 2 === 1 ? "bg-light-grey/60" : "bg-white"}>
                  <td className="px-3 py-1.5 text-dark-text">{formatHour(d.hour)}</td>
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
