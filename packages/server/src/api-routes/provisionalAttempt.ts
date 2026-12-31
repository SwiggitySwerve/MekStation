import { isValidUUID } from '@/utils/uuid';

import { RequestRefusal } from './routeHelpers.http';

/** Older pages made provisional records without naming the attempt. */
export function provisionalAttempt(value: unknown): string | undefined {
  if (value === undefined) return;
  if (typeof value !== 'string' || !isValidUUID(value))
    throw new RequestRefusal(400, { error: 'Invalid provisional attempt id' });
  return value;
}
