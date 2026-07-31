import { getSession } from "./auth";

const FALLBACK_CURRENCY = "USD";

export interface CurrencyOption {
  code: string;
  name: string;
}

/**
 * Every world currency this business could pick, generated from the browser's own
 * ISO 4217 data via Intl - not a hardcoded shortlist, so it never goes stale.
 *
 * Client-only: Node's ICU data (server render) and the browser's ICU data (client
 * render) don't always agree on the exact set of supported codes, so calling this
 * during SSR and again on the client can produce two different lists at the same
 * array position and trigger a hydration mismatch. Callers must only invoke this
 * from inside an effect (after mount), never during render - the same rule
 * useSession follows for anything that can differ between server and client.
 */
export function getAllCurrencies(): CurrencyOption[] {
  const codes = Intl.supportedValuesOf("currency");
  const names = new Intl.DisplayNames(["en"], { type: "currency" });
  return codes
    .map((code) => ({ code, name: names.of(code) ?? code }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** The logged-in user's tenant currency, or USD if none is known yet (e.g. SUPER_ADMIN). */
export function getCurrentCurrency(): string {
  return getSession()?.user.currency || FALLBACK_CURRENCY;
}

/**
 * Formats an amount in the caller's tenant currency using Intl.NumberFormat, which
 * handles every currency's symbol, decimal places and positioning automatically
 * (e.g. $100.00, R100.00, £100.00, ¥100 with no decimals). Pass `currencyCode`
 * explicitly only when formatting an amount that isn't in the viewer's own currency.
 */
export function formatCurrency(amount: number | string, currencyCode?: string): string {
  const value = typeof amount === "string" ? Number(amount) : amount;
  const code = currencyCode || getCurrentCurrency();
  try {
    return new Intl.NumberFormat(undefined, { style: "currency", currency: code }).format(
      Number.isFinite(value) ? value : 0,
    );
  } catch {
    // An unrecognized code should never reach here (validated server-side), but fall
    // back to a plain number rather than crashing the page.
    return (Number.isFinite(value) ? value : 0).toFixed(2);
  }
}
