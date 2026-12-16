import type { IMovementInvalidPayload } from '@/types/gameplay/GameSessionMovementEvents';

/**
 * Whether a movement rejection may disclose an occupant's position: an
 * occupied destination, a path that found no legal route, or details that
 * mention an occupied hex. Under fog the mover must not learn that a hidden
 * unit stands there, so callers replace these with a visible-only answer.
 *
 * Single owner for the P2P translator's fog revalidation and the live
 * event log's display copy.
 */
export function isOccupancyDisclosingMovementRejection(
  reason: IMovementInvalidPayload['reason'] | undefined,
  details: string | undefined,
): boolean {
  return (
    reason === 'DestinationOccupied' ||
    reason === 'NoLegalPath' ||
    (details ?? '').toLowerCase().includes('occupied')
  );
}
