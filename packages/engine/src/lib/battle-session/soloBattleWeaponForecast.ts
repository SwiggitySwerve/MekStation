/**
 * Weapon forecast for the solo battle board: the projection the engine
 * stamps on a declared attack, shown before the player proposes it.
 */
import type { ISoloCombatProfile } from '@/lib/battle-session/soloRoster';
import type {
  ICombatWeaponRangeOption,
  IGameSession,
  IHexGrid,
} from '@/types/gameplay';

import { RangeBracket } from '@/types/gameplay';
import { plural } from '@/utils/formatting/plural';
import { weaponsNow } from '@/utils/gameplay/aerospace/podWeapons';
import { getLiveWeaponLegality } from '@/utils/gameplay/attackLegality';
import { projectCommittedAttack } from '@/utils/gameplay/combatProjection.committedAttack';
import { weaponsWithArrays } from '@/utils/gameplay/machineGunArrays';
import { hasGunneryAptitude } from '@/utils/gameplay/naturalAptitude';
import { getTwoD6HitProbability } from '@/utils/gameplay/toHit/forecast';
import { sessionCombatState } from '@/utils/gameplay/unitRosterTypes';
import { volleyFireBlockedReason } from '@/utils/gameplay/volleyFire';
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

function readyNote(
  option: ICombatWeaponRangeOption,
  toHit: number,
  aptitude: boolean,
): string {
  return [
    BRACKET_LABEL[option.rangeBracket],
    `TN ${toHit}`,
    `${getTwoD6HitProbability(toHit, aptitude)}%`,
    ...(option.minimumRangePenalty ? ['Minimum range'] : []),
    ...(option.ammoRemaining !== undefined
      ? [plural(option.ammoRemaining, 'round')]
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
  built: Pick<ISoloCombatProfile, 'id' | 'weapons'>,
  targetId: string | null,
  /** What the player ticked, in order; every weapon when left out. */
  chosenWeaponIds: readonly string[] = built.weapons.map(({ id }) => id),
): readonly IWeaponOption[] {
  const attacker = session.currentState.units[built.id];
  const adapted = {
    id: built.id,
    weapons: weaponsNow(built.weapons, attacker, grid),
  };
  const options = unitWeaponOptions(session, grid, adapted, targetId);
  const available = new Set(
    options.filter((option) => option.available).map(({ id }) => id),
  );
  const context = {
    optionalRules: session.config.optionalRules,
    declaredWeaponIds: chosenWeaponIds.filter((id) => available.has(id)),
    roster: adapted.weapons,
  };
  return options.map((option) => {
    const weapon = adapted.weapons.find(({ id }) => id === option.id);
    const reason =
      option.available &&
      weapon &&
      volleyFireBlockedReason(attacker, weapon, context);
    return reason ? { ...option, available: false, note: reason } : option;
  });
}

function unitWeaponOptions(
  session: IGameSession,
  grid: IHexGrid,
  adapted: Pick<ISoloCombatProfile, 'id' | 'weapons'>,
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
      ? projectCommittedAttack({
          input: { session, grid, attackerId: adapted.id, targetId },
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
  return weaponsWithArrays(adapted.weapons, attacker).map((weapon) => {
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
        note:
          legal.cause === 'capacitor_charging'
            ? 'Charging Capacitor'
            : legal.cause === 'chain_whip_grapple'
              ? 'Chain Whip Grip'
              : legal.reason === 'WeaponJammed'
                ? 'Jammed'
                : 'Destroyed',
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
        note: readyNote(option, toHit, hasGunneryAptitude(attacker?.abilities)),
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
