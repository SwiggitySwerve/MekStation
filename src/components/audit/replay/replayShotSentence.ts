/** @spec openspec/changes/version-battle-turn-sequence/specs/replay-library/spec.md */
import type { IGameEvent } from '@/types/gameplay';

import {
  shotOutcome,
  ShotOutcomeKind,
} from '@/components/gameplay/turnSequence/shotOutcome';
import {
  attackSentence,
  mountKey,
  revealedWeaponNames,
} from '@/components/gameplay/turnSequence/shotSummary';
import { getAttackResolvedPayload } from '@/utils/gameplay/eventPayloads';

export interface IReplayShotSentence {
  readonly attackerId?: string;
  readonly targetId?: string;
  /** Absent until a declaration has revealed it. */
  readonly weapon?: string;
  readonly hit: boolean;
  /** The roll was good, but cover took the shot. */
  readonly covered: boolean;
  readonly damage?: number;
  readonly location?: string;
  readonly text: string;
}

/** A resolved shot may use only the names and results already on this recording. */
export function replayShotSentence(
  events: readonly IGameEvent[],
  index: number,
  names: Readonly<Record<string, string>>,
): IReplayShotSentence | undefined {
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
  const outcome = attacker ? shotOutcome(seen, index) : undefined;
  const text = attackSentence(
    identified ? shot : { ...shot, weaponId: '' },
    names,
    weapons,
    outcome,
  );
  return {
    attackerId: shot.attackerId,
    targetId: shot.targetId,
    weapon: identified || undefined,
    hit: shot.hit,
    covered: outcome?.kind === ShotOutcomeKind.CoverAbsorbed,
    damage: shot.damage,
    location: shot.location,
    text,
  };
}
