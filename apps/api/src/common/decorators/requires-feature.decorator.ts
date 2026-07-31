import { SetMetadata } from '@nestjs/common';

export type FeatureKey = 'loyalty' | 'giftCards' | 'cheques' | 'promotions';

export const REQUIRES_FEATURE_KEY = 'requiresFeature';

/** Marks a route as unavailable when the tenant has turned this feature off. */
export const RequiresFeature = (feature: FeatureKey) =>
  SetMetadata(REQUIRES_FEATURE_KEY, feature);
