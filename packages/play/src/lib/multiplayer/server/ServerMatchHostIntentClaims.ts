/** A claim read off an intent payload is an input to a check and grants nothing. */

import type { IIntent } from '@/types/multiplayer/Protocol';

/**
 * The unit a command ACTS WITH, which is the only one ownership
 * constrains. Attacks name their actor `attackerId`; everything
 * unit-scoped else names it `unitId`. `targetId` is pointedly not read —
 * shooting a unit you do not own is the entire game.
 */
export function readActorUnitId(intent: IIntent['intent']): string | null {
  return (
    readOptionalStringField(intent, 'unitId') ??
    readOptionalStringField(intent, 'attackerId') ??
    null
  );
}

/**
 * Reads a non-empty string property if the payload owns that key.
 */
function readOptionalStringField(
  intent: IIntent['intent'],
  key: string,
): string | undefined {
  if (!Object.prototype.hasOwnProperty.call(intent, key)) return undefined;
  const candidate = Reflect.get(intent, key);
  if (typeof candidate !== 'string' || candidate.length === 0) return undefined;
  return candidate;
}
