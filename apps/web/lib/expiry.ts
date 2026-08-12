// Section 6.7: shared expiry-countdown math, used by the Owner Dashboard's
// banner (trial and paid-subscription cases) and the Super Admin's All
// Businesses / Demo Businesses lists - one place for "how many days until
// this date" and the "getting close" threshold, instead of each surface
// reimplementing the arithmetic.

/** Whole days from now until `dateIso`, rounded up - 0 means "today", negative means past. */
export function daysUntil(dateIso: string): number {
  return Math.ceil(
    (new Date(dateIso).getTime() - new Date().getTime()) / (24 * 60 * 60 * 1000),
  );
}

/** Section 6.7's own threshold: "expiring in X days" once within 30 days of the end date. */
export const EXPIRING_SOON_THRESHOLD_DAYS = 30;

export function isExpiringSoon(dateIso: string): boolean {
  const days = daysUntil(dateIso);
  return days >= 0 && days <= EXPIRING_SOON_THRESHOLD_DAYS;
}
