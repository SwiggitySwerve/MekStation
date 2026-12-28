/**
 * Swarm attacks of battle armor and platoons: who is attached and where it
 * hits (MegaMek 48fcb2f64). What it does each turn is in `swarmDamage.ts`,
 * apart because match lists and reports read this file. The attack roll is in
 * `physicalAttacks/swarmAttack.ts`, the battle's events in `swarmSession.ts`.
 */

import {
  GamePhase,
  type CombatLocation,
  type IUnitGameState,
} from '@/types/gameplay';

import { chainWhipPartnerId, isHeldInGrapple } from '../chainWhipHold';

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

/** Who swarms whom and who holds whom in a grapple, for a unit's details. */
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
      isHeldInGrapple(unit) ? 'Held by the chain whip of' : 'Chain whip holds',
      chainWhipPartnerId(unit),
    ),
    ...line(
      'No moving or leaving until free of the grapple with',
      chainWhipPartnerId(unit) === undefined ? unit.grappledUnitId : undefined,
    ),
  ];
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

/** Whether the target is infantry or battle armor clinging to this attacker. */
export function targetIsSwarmingInfantryOnAttacker(
  attackerId: string,
  target: IUnitGameState | undefined,
): boolean {
  if (!target?.isSwarming) return false;
  const unitType = target.unitType?.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (
    target.combatState?.kind !== 'squad' &&
    unitType !== 'infantry' &&
    unitType !== 'battlearmor'
  ) {
    return false;
  }
  const hostId = swarmHostId(target);
  return hostId === undefined || hostId === attackerId;
}
