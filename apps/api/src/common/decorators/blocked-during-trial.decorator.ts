import { SetMetadata } from '@nestjs/common';

export const BLOCKED_DURING_TRIAL_KEY = 'blockedDuringTrial';

// Section 6.2: marks a route (or every route on a controller, applied at
// the class level) as unavailable to a tenant currently on the self-
// service trial. `featureName` is only used for the 403's message.
export const BlockedDuringTrial = (featureName: string) =>
  SetMetadata(BLOCKED_DURING_TRIAL_KEY, featureName);
