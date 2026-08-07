// Chart data colors (UI-CRIT-01 analytics dashboard). recharts renders SVG
// with inline `fill`/`stroke` attributes, so these need to be raw hex, not
// Tailwind classes - kept in sync with the --color-chart-* tokens in
// globals.css, which is what non-chart UI should reference instead.
//
// Every value here was run through the dataviz skill's validate_palette.js
// against this app's white (#ffffff) card surface - nothing is eyeballed:
//
//   - CHART_TEAL (#00939f): the brand teal (#028090) FAILS the chroma floor
//     check (reads as gray for a data mark, OKLCH C=0.095 vs the 0.10 floor)
//     even though it's a perfectly good UI accent color for buttons/links.
//     #00939f is the nearest teal that clears lightness + chroma + contrast,
//     used for every single-series/magnitude chart (revenue trend, top
//     products, branch comparison, the heatmap's "hot" end).
//   - The 4-slot categorical set (blue/orange/aqua/yellow) is the dataviz
//     skill's own validated default order, used only for the payment-method
//     donut (the one chart here where series identity, not magnitude, is
//     the job). Validated including the pie chart's wrap-around adjacency
//     (slot 4 -> slot 1), not just the linear array order. Aqua and yellow
//     sit below 3:1 contrast on white by design (a documented WARN, not a
//     defect) - the relief is direct labels, which PaymentMethodDonut
//     always renders (never color-only).
export const CHART_TEAL = "#00939f";

export const CHART_CATEGORICAL = [
  "#2a78d6", // blue
  "#eb6834", // orange
  "#1baf7a", // aqua
  "#eda100", // yellow
] as const;

export const CHART_GRID = "#e2e8f0";

// Text tokens for chart labels/axes - never the series color itself, per the
// dataviz skill's "text never wears the data color" rule.
export const CHART_TEXT_PRIMARY = "#1e293b"; // matches --color-dark-text
export const CHART_TEXT_MUTED = "#64748b"; // matches --color-muted-text

export const PAYMENT_METHOD_COLORS: Record<string, string> = {
  CASH: CHART_CATEGORICAL[0],
  CARD: CHART_CATEGORICAL[1],
  BANK: CHART_CATEGORICAL[2],
  CREDIT: CHART_CATEGORICAL[3],
};
