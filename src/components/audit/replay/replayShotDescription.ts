/** @spec openspec/changes/version-battle-turn-sequence/specs/replay-library/spec.md */
import type { IGameEvent, IUnitToken } from '@/types/gameplay';

import { shotOutcome } from '@/components/gameplay/turnSequence/shotOutcome';
import {
  attackSentence,
  mountKey,
  revealedWeaponNames,
} from '@/components/gameplay/turnSequence/shotSummary';
import { getAttackResolvedPayload } from '@/utils/gameplay/eventPayloads';
import { isTokenVisibleToViewer } from '@/utils/gameplay/viewerTokenVisibility';

/** A resolved shot may use only the names and results already on this recording. */
export function replayShotDescription(
  events: readonly IGameEvent[],
  index: number,
  tokens: readonly IUnitToken[],
): string | undefined {
  const event = events[index];
  const shot = event && getAttackResolvedPayload(event);
  if (
    !shot ||
    typeof shot.hit !== 'boolean' ||
    [
      shot.attackerId,
      shot.targetId,
      shot.weaponId,
      shot.location,
      shot.attackerArc,
    ].some((value) => value !== undefined && typeof value !== 'string') ||
    (shot.damage !== undefined && !Number.isFinite(shot.damage))
  )
    return undefined;

  const names: Record<string, string> = Object.create(null);
  for (const token of tokens) {
    if (isTokenVisibleToViewer(token) && token.name !== token.unitId)
      names[token.unitId] = token.name;
  }
  // Even an immediately following terrain change is still in the future.
  const seen = events.slice(0, index + 1);
  const weapons = revealedWeaponNames(seen);
  const attacker = shot.attackerId && names[shot.attackerId];
  const identified =
    attacker &&
    shot.weaponId &&
    weapons[mountKey(shot.attackerId, shot.weaponId)];
  // The live formatter also accepts a local mount catalog. A replay has only
  // the recording and must never substitute a mount id for a withheld name.
  const sentence = attackSentence(
    identified ? shot : { ...shot, weaponId: '' },
    names,
    weapons,
    attacker ? shotOutcome(seen, index) : undefined,
  );
  return attacker ? attacker + ' \u00b7 ' + sentence : sentence;
}
