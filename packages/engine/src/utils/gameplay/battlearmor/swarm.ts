/**
 * Swarm attacks of battle armor and platoons: who is attached, what it does
 * each turn and where it lands (MegaMek 48fcb2f64). The attack roll is in
 * `physicalAttacks/swarmAttack.ts`, the battle's events in `swarmSession.ts`.
 */

import type { ISmallUnitWeaponFacts } from '@/types/gameplay/SmallUnitWeaponTypes';

import {
  GamePhase,
  type CombatLocation,
  type IUnitGameState,
} from '@/types/gameplay';

import { chainWhipPartnerId, isHeldByChainWhip } from '../chainWhipHold';
import { platoonLine, sameHexFire } from '../infantry/closeCombat';
import { platoonHitDamage } from '../infantry/platoonFire';
import { hasSPA } from '../spaModifiers/canonicalize';
import { getSurvivingTroopers } from './state';

/** The 'Mech or vehicle the squad is attached to, if it is. */
export function swarmHostId(
  unit: Pick<IUnitGameState, 'combatState'> | undefined,
): string | undefined {
  const combat = unit?.combatState;
  return combat?.kind === 'squad' || combat?.kind === 'platoon'
    ? combat.state.swarmingUnitId
    : undefined;
}

/**
 * Whether an attached squad has no turn in this phase: it moves with its host.
 * Its one order, letting go, is given in the weapon phase, where it cannot
 * fire at anything else.
 */
export function swarmSitsOutPhase(
  unit: Pick<IUnitGameState, 'combatState'>,
  phase: GamePhase | undefined,
): boolean {
  return (
    (phase === GamePhase.Movement || phase === GamePhase.PhysicalAttack) &&
    swarmHostId(unit) !== undefined
  );
}

/** Who swarms whom and who holds whom in a chain whip, for a unit's details. */
export function holdStatusLines(
  unit: Pick<
    IUnitGameState,
    | 'combatState'
    | 'swarmedByUnitId'
    | 'grappledUnitId'
    | 'isGrappleAttacker'
    | 'isChainWhipGrappled'
  >,
  roster: readonly { readonly id: string; readonly name: string }[],
): readonly string[] {
  // `roster` holds the units the viewer may be told of; others stay unsaid.
  const line = (words: string, id: string | undefined): readonly string[] => {
    const name = roster.find((entry) => entry.id === id)?.name;
    return name === undefined ? [] : [`${words} ${name}`];
  };
  return [
    ...line('Swarming', swarmHostId(unit)),
    ...line('Swarmed by', unit.swarmedByUnitId),
    ...line(
      isHeldByChainWhip(unit)
        ? 'Held by the chain whip of'
        : 'Chain whip holds',
      chainWhipPartnerId(unit),
    ),
  ];
}

/**
 * One turn's damage of an attached squad, all to one location: its weapons
 * that are not missiles, body mounted or infantry arms (a squad weapon once per
 * active trooper), two per suit for a myomer booster, one per vibro claw and
 * one per suit for TSM implants (BattleArmor.java:1463-1501,
 * SwarmWeaponAttackHandler.java:65-74). A platoon does its weapons' fire.
 */
export function swarmDamage(unit: IUnitGameState): number {
  // A platoon swarms with its own fire: every trooper hits
  // (InfantryWeaponHandler.java:110-123), with what implants, prosthetics and
  // the beast add in the same hex (:129-244). A weapon that cannot pierce
  // armor does nothing to a 'Mech or vehicle (:270-275, 415).
  if (unit.combatState?.kind === 'platoon') {
    const { damagePerTrooper = 0, survivingTroopers } = unit.combatState.state;
    const line: ISmallUnitWeaponFacts = platoonLine(unit) ?? {
      carriedBy: 'platoon',
    };
    if (line.nonPenetrating || survivingTroopers === 0) return 0;
    return platoonHitDamage(
      damagePerTrooper,
      survivingTroopers,
      sameHexFire(line, unit.abilities ?? [], false),
    );
  }
  if (unit.combatState?.kind !== 'squad') return 0;
  const squad = unit.combatState.state;
  const active = getSurvivingTroopers(squad);
  if (active === 0) return 0;
  const { perTrooper = 0, flat = 0 } = squad.swarmDamage ?? {};
  const perSuit =
    (squad.hasMyomerBooster ? 2 : 0) +
    (hasSPA(unit.abilities ?? [], 'tsm_implant') ? 1 : 0);
  return (
    perTrooper * active +
    flat +
    squad.vibroClawCount +
    perSuit * squad.squadSize
  );
}

/** The swarm hit table, 2D6 from 2 to 12 (Mek.java:3014-3058). */
const SWARM_HIT_TABLE: readonly CombatLocation[] = [
  'head',
  'center_torso_rear',
  'right_torso_rear',
  'right_torso',
  'right_arm',
  'center_torso',
  'left_arm',
  'left_torso',
  'left_torso_rear',
  'center_torso_rear',
  'head',
];

export function swarmHitLocation(roll: number): CombatLocation {
  return SWARM_HIT_TABLE[roll - 2] ?? 'center_torso';
}
