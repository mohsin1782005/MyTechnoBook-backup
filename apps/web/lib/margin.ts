// UI-CRIT-06: gross margin % = (unitPrice - costPrice) / unitPrice * 100.
// Pure client-side arithmetic - both figures are already on every Product
// object once GET /products includes costPrice, so there's no reason for
// the backend to compute this too.
//
// costPrice <= 0 is treated as "not set", not "this costs nothing" - the
// column defaults every product to 0 until a cost is entered manually or a
// PO is received (see purchase-orders.service.ts's weighted-average
// update), so computing a margin against it would show a misleading 100%
// on every product that simply hasn't had a cost entered yet, not an
// honest "we don't know this product's margin".
export function marginPct(unitPrice: string | number, costPrice: string | number): number | null {
  const price = Number(unitPrice);
  const cost = Number(costPrice);
  if (!Number.isFinite(price) || price <= 0) return null;
  if (!Number.isFinite(cost) || cost <= 0) return null;
  return ((price - cost) / price) * 100;
}

// "—" matches this app's existing convention for an absent value (sku,
// barcode, category all render the same way when unset elsewhere in this
// screen) rather than inventing a new "empty" convention just for margin.
export function formatMarginPct(unitPrice: string | number, costPrice: string | number): string {
  const pct = marginPct(unitPrice, costPrice);
  return pct === null ? "—" : `${pct.toFixed(0)}%`;
}
