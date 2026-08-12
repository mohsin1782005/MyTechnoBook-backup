import { getSession } from "./auth";

/**
 * Section 6.1: true only for a tenant that signed up via the self-service
 * 30-day-trial path. No expiry enforcement exists yet - trialEndsAt is
 * currently a permanent "signed up via trial" marker, not a live cutoff -
 * so this is a simple presence check, not a date comparison.
 */
export function isInTrial(): boolean {
  return Boolean(getSession()?.user.trialEndsAt);
}
