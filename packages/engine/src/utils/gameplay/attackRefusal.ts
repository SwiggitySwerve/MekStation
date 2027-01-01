import type { IAttackInvalidPayload } from '@/types/gameplay/GameSessionAttackEvents';

export const NO_VALID_WEAPONS = 'No valid weapons selected for this attack';

export const INFANTRY_PROTECTED =
  'Infantry inside a building cannot be shot from outside; shoot at the building';

export function attackRefusalReason(
  reason: IAttackInvalidPayload['reason'] | undefined,
): string {
  return typeof reason === 'string' && reason
    ? reason.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase()
    : 'that attack was not possible';
}

/** A reason the viewer was allowed to receive. Details can include hidden
 * coordinates and unit ids, so only these fixed errors may be shown. */
export function attackRefusal({
  reason,
  details,
}: Partial<IAttackInvalidPayload>): string {
  if (details === NO_VALID_WEAPONS || details === INFANTRY_PROTECTED)
    return details + '.';
  if (typeof reason !== 'string' || !reason)
    return 'That attack was not possible.';
  return `Attack refused: ${attackRefusalReason(reason)}.`;
}
