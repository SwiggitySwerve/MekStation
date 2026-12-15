/**
 * Weapon forecast for the solo battle board: the projection the engine
 * stamps on a declared attack, shown before the player proposes it.
 * @spec openspec/specs/game-engine-orchestration/spec.md
 */
import type { ISoloPlayerView } from '@/lib/campaign/battle/soloPlayerView';
import type {
  ICombatWeaponRangeOption,
  IGameSession,
  IHexGrid,
} from '@/types/gameplay';

import { deriveCommittedAttackProjection } from '@/engine/InteractiveSession.actions.attackProjection';
import { RangeBracket } from '@/types/gameplay';
import { getLiveWeaponLegality } from '@/utils/gameplay/attackLegality';
import { getTwoD6HitProbability } from '@/utils/gameplay/toHit/forecast';
import { sessionCombatState } from '@/utils/gameplay/unitRosterTypes';
import { buildWeaponAttacks } from '@/utils/gameplay/weaponAttackBuilder';

export interface IWeaponOption {
  readonly id: string;
  readonly name: string;
  readonly heat: number;
  readonly bracket: RangeBracket;
  readonly available: boolean;
  /** Engine target number for this weapon fired alone, when it can fire. */
  readonly toHit?: number;
  /** Rounds left before firing, for weapons that use ammunition. */
  readonly ammoRemaining?: number;
  readonly note: string;
}

const BRACKET_LABEL: Record<RangeBracket, string> = {
  [RangeBracket.Short]: 'Short',
  [RangeBracket.Medium]: 'Medium',
  [RangeBracket.Long]: 'Long',
  [RangeBracket.Extreme]: 'Extreme',
  [RangeBracket.OutOfRange]: 'Out of range',
};

function sentence(reason: string): string {
  return reason.charAt(0).toUpperCase() + reason.slice(1);
}

function readyNote(option: ICombatWeaponRangeOption, toHit: number): string {
  return [
    BRACKET_LABEL[option.rangeBracket],
    `TN ${toHit}`,
    `${getTwoD6HitProbability(toHit)}%`,
    ...(option.minimumRangePenalty ? ['Minimum range'] : []),
    ...(option.ammoRemaining !== undefined
      ? [`${option.ammoRemaining} rounds`]
      : []),
  ].join(' · ');
}

/**
 * Per-weapon forecast from the projection the engine stamps on a declared
 * attack: live weapon legality, mount arcs, ammunition, line of sight,
 * recorded optional rules and conditions, and the to-hit number. The
 * server still validates the declaration it receives.
 */
export function weaponOptions(
  session: IGameSession,
  grid: IHexGrid,
  adapted: Pick<ISoloPlayerView['playerAdapted'][number], 'id' | 'weapons'>,
  targetId: string | null,
): readonly IWeaponOption[] {
  const { units } = sessionCombatState(session);
  const attacker = units[adapted.id];
  const target = targetId ? units[targetId] : undefined;
  const legality = new Map(
    adapted.weapons.map((weapon) => [
      weapon.id,
      getLiveWeaponLegality(weapon, attacker, { roster: adapted.weapons }),
    ]),
  );
  const legalIds = adapted.weapons
    .filter((weapon) => legality.get(weapon.id)?.legal)
    .map((weapon) => weapon.id);
  const projection =
    attacker && target && targetId && legalIds.length
      ? deriveCommittedAttackProjection({
          input: {
            session,
            grid,
            weaponsByUnit: new Map([[adapted.id, adapted.weapons]]),
            attackerId: adapted.id,
            targetId,
            weaponIds: legalIds,
          },
          weaponAttacks: buildWeaponAttacks(
            legalIds,
            adapted.weapons,
            adapted.id,
            undefined,
            { attackerUnit: attacker },
          ),
          targetHex: target.position,
        })
      : undefined;
  return adapted.weapons.map((weapon) => {
    const base = {
      id: weapon.id,
      name: weapon.name,
      heat: weapon.heat,
      bracket: RangeBracket.OutOfRange,
      available: false,
    };
    const legal = legality.get(weapon.id);
    if (legal && !legal.legal)
      return {
        ...base,
        note: legal.reason === 'WeaponJammed' ? 'Jammed' : 'Destroyed',
      };
    if (!target) return { ...base, note: 'Choose a target' };
    const option = projection?.weaponRangeOptions.find(
      (candidate) => candidate.weaponId === weapon.id,
    );
    if (!projection || !option)
      return { ...base, note: 'No forecast for this target' };
    const toHit = option.toHitNumber;
    const ammo =
      option.ammoRemaining !== undefined
        ? { ammoRemaining: option.ammoRemaining }
        : {};
    if (
      option.available &&
      projection.attackable &&
      toHit !== undefined &&
      Number.isFinite(toHit)
    )
      return {
        ...base,
        ...ammo,
        bracket: option.rangeBracket,
        available: true,
        toHit,
        note: readyNote(option, toHit),
      };
    return {
      ...base,
      ...ammo,
      bracket: option.rangeBracket,
      note: sentence(
        option.blockedReason ??
          projection.blockedReason ??
          projection.attackInvalidDetails ??
          'Cannot hit this target',
      ),
    };
  });
}
