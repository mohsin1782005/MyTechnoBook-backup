import { getSession } from "./auth";

export type FeatureKey = "loyalty" | "giftCards" | "cheques" | "promotions";

/**
 * A missing key (or no enabledFeatures object at all - e.g. SUPER_ADMIN, or a session
 * saved before this existed) means enabled, mirroring the backend guard's default.
 */
export function isFeatureEnabled(feature: FeatureKey): boolean {
  const enabled = getSession()?.user.enabledFeatures?.[feature];
  return enabled !== false;
}
