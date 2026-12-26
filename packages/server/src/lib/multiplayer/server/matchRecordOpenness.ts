/** The answers of a device that does not pass a match record on, or take it. */

import type { IMatchRecordRefusal } from '@/lib/multiplayer/server/matchRecordTypes';

export const refused = (
  reason: IMatchRecordRefusal['reason'],
  sequence: number | null,
  message: string,
): IMatchRecordRefusal => ({ kind: 'refused', reason, sequence, message });

/**
 * The one answer about a battle that still runs, whatever happened in it. An
 * answer that waited for hidden mines or a sealed order, or a count that stood
 * still for them, would tell of them. So would an exception for a battle that
 * hides nothing: every battle has sealed orders.
 */
export const notOverYet = (): IMatchRecordRefusal =>
  refused(
    'hidden-information',
    null,
    'The record of a battle is passed on once the battle is over.',
  );
