"use client";

import { useState, type ReactNode } from "react";
import { Table2, BarChart3 } from "lucide-react";

/**
 * Shared shell for every analytics chart: title, the app's standard `.card`
 * chrome, and a "View as table" toggle - the dataviz skill's accessibility
 * pass requires a table view to exist alongside every chart, not just a
 * tooltip. `table` and `chart` render the same underlying data two ways;
 * this component only owns which one is currently visible.
 */
export default function ChartCard({
  title,
  subtitle,
  chart,
  table,
  isEmpty,
  emptyLabel = "No data in this date range.",
}: {
  title: string;
  subtitle?: string;
  chart: ReactNode;
  table: ReactNode;
  isEmpty?: boolean;
  emptyLabel?: string;
}) {
  const [showTable, setShowTable] = useState(false);

  return (
    <div className="card flex flex-col gap-3 p-5">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-navy">{title}</h3>
          {subtitle && <p className="text-xs text-muted-text">{subtitle}</p>}
        </div>
        {!isEmpty && (
          <button
            type="button"
            onClick={() => setShowTable((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-md border border-zinc-200 px-2.5 py-1.5 text-xs font-medium text-muted-text transition-colors duration-150 hover:border-teal hover:text-teal"
            aria-label={showTable ? "Show chart" : "View as table"}
          >
            {showTable ? <BarChart3 className="h-3.5 w-3.5" /> : <Table2 className="h-3.5 w-3.5" />}
            {showTable ? "View chart" : "View as table"}
          </button>
        )}
      </div>

      {isEmpty ? (
        <div className="flex h-40 items-center justify-center text-sm text-muted-text">
          {emptyLabel}
        </div>
      ) : showTable ? (
        table
      ) : (
        chart
      )}
    </div>
  );
}
