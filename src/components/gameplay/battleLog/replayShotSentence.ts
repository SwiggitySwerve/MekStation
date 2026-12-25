import type { IGameEvent, IHitGroup } from '@/types/gameplay';

import { rollComparison } from '@/components/gameplay/rollReadout';
import {
  shotOutcome,
  ShotOutcomeKind,
} from '@/components/gameplay/turnSequence/shotOutcome';
import { attackSentence } from '@/components/gameplay/turnSequence/shotSummary';
import {
  mountKey,
  revealedWeaponNames,
} from '@/lib/battle-session/battleWeaponNames';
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
  readonly hitGroups?: readonly IHitGroup[];
  readonly roll: string;
  readonly text: string;
}

/** Even an immediately following terrain change is still in the future. An
 * outcome reads its own turn only, so nothing earlier is copied. */
function outcomeSoFar(events: readonly IGameEvent[], index: number) {
  let start = index;
  while (events[start - 1]?.turn === events[index].turn) start--;
  return shotOutcome(events.slice(start, index + 1), index - start);
}

/** A resolved shot may use only the names and results already on this recording. */
export function replayShotSentence(
  events: readonly IGameEvent[],
  index: number,
  names: Readonly<Record<string, string>>,
  /** Weapon names the caller already gathered. */
  known?: Readonly<Record<string, string>>,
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

  const weapons = known ?? revealedWeaponNames(events.slice(0, index));
  const attacker = shot.attackerId && names[shot.attackerId];
  const identified =
    attacker &&
    shot.weaponId &&
    weapons[mountKey(shot.attackerId, shot.weaponId)];
  // The live formatter also accepts a local mount catalog. A replay has only
  // the recording and must never substitute a mount id for a withheld name.
  const outcome = attacker ? outcomeSoFar(events, index) : undefined;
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
    hitGroups: shot.hitGroups,
    roll: rollComparison(shot.roll, shot.toHitNumber).trim(),
    text,
  };
}
