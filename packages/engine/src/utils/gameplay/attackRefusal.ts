import type { IAttackInvalidPayload } from '@/types/gameplay/GameSessionAttackEvents';

export const NO_VALID_WEAPONS = 'No valid weapons selected for this attack';

export function attackRefusalReason(
  reason: IAttackInvalidPayload['reason'] | undefined,
): string {
  return typeof reason === 'string' && reason
    ? reason.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase()
    : 'that attack was not possible';
}

/** A reason the viewer was allowed to receive. Details can include hidden
 * coordinates and unit ids, so only the fixed selection error may be shown. */
export function attackRefusal({
  reason,
  details,
}: Partial<IAttackInvalidPayload>): string {
  if (details === NO_VALID_WEAPONS) return NO_VALID_WEAPONS + '.';
  if (typeof reason !== 'string' || !reason)
    return 'That attack was not possible.';
  return `Attack refused: ${attackRefusalReason(reason)}.`;
}
