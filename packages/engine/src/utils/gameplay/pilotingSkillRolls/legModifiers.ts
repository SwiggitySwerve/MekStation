import type { IUnitGameState } from '@/types/gameplay';

import { ActuatorType } from '@/types/construction/MechConfigurationSystem';
import { itemAt } from '@/utils/indexed';

import type { ILegged } from '../legLocations';
import type { IPSRModifier } from './types';

import { legDamage, type LegActuator } from '../legDamage';

interface ILegPilotingInput extends Partial<
  Pick<IUnitGameState, 'componentDamage' | 'destroyedLocations'>
> {
  readonly isQuadMek?: boolean;
  readonly isTripodMek?: boolean;
  /** Recorded only on a QuadVee on its tracks or wheels. */
  readonly motiveDamage?: boolean;
  /** A QuadVee that changes mode this turn. */
  readonly convertingNow?: boolean;
}

const LOST_LEG = 5;
const ALL_FOUR_LEGS = -2;
const ALL_THREE_LEGS = -1;

const ACTUATORS: Readonly<
  Record<LegActuator, { readonly name: string; readonly value: number }>
> = {
  [ActuatorType.HIP]: { name: 'hip', value: 2 },
  [ActuatorType.UPPER_LEG]: { name: 'upper leg', value: 1 },
  [ActuatorType.LOWER_LEG]: { name: 'lower leg', value: 1 },
  [ActuatorType.FOOT]: { name: 'foot', value: 1 },
};

/**
 * What a 'Mech's legs add to every piloting roll (MegaMek 48fcb2f64, Total
 * Warfare rules). Two or three legs: +5 for each one lost, and three whole ones
 * give -1 (TWRulesPSR.java:98-125, TripodMek.java:287-312). Four legs: -2 while
 * all stand and the unit does not convert, and one +5 once two are lost (QuadMek.java:323-372, TWRulesUnits
 * .java:108-112); past two the roll fails, and +5 a leg is what the pilot then
 * rolls against to avoid a wound (TWRulesPilot.java:80-88). Destroyed actuators
 * in the other legs add up.
 */
export function legPilotingModifiers(
  input: ILegPilotingInput,
): readonly IPSRModifier[] {
  const fourLegged = input.isQuadMek === true;
  const { lost, actuators } = legDamage(input, fourLegged);
  const whole = fourLegged
    ? [{ name: 'Quad bonus', value: ALL_FOUR_LEGS, source: 'quad' }]
    : input.isTripodMek
      ? [{ name: 'Tripod bonus', value: ALL_THREE_LEGS, source: 'tripod' }]
      : [];
  const charged = lost.slice(
    lost.length - chargedLegs(lost.length, fourLegged),
  );
  return [
    ...(lost.length === 0 && !input.convertingNow ? whole : []),
    ...charged.map((location) => ({
      name: `${legName(location, fourLegged)} destroyed`,
      value: LOST_LEG,
      source: 'leg',
    })),
    ...actuators.map(({ location, actuator }) => ({
      name: `${legName(location, fourLegged)}: ${ACTUATORS[actuator].name} actuator destroyed`,
      value: ACTUATORS[actuator].value,
      source: 'actuator',
    })),
  ];
}

/** How many lost legs cost +5: four-legged, the first of two costs only the bonus. */
function chargedLegs(lost: number, fourLegged: boolean): number {
  return fourLegged && (lost === 1 || lost === 2) ? lost - 1 : lost;
}

/**
 * What a 'Mech's check adds for legs lost in this phase. MegaMek takes the
 * legs as they were before the phase and adds +5 for each one lost in it
 * (TWRulesPSR.java:181, Mek.java:6279-6284). `legPilotingModifiers` already
 * counts them as lost, so this is the difference.
 */
export function lostLegModifier(
  unit: ILegged & { readonly destroyedLocations?: readonly string[] },
  lostNow: number,
): number {
  const fourLegged = unit.isQuad === true;
  const lost = legDamage(unit, fourLegged).lost.length;
  const bonus = fourLegged ? ALL_FOUR_LEGS : unit.isTripod ? ALL_THREE_LEGS : 0;
  const legs = (gone: number) =>
    gone === 0 ? bonus : LOST_LEG * chargedLegs(gone, fourLegged);
  return legs(lost - lostNow) + LOST_LEG * lostNow - legs(lost);
}

/**
 * Whether too few legs are left to pass any piloting roll: a biped's second or
 * a four-legged 'Mech's third (Entity.java:8887-8905).
 */
export function legsCannotHold(input: ILegPilotingInput): boolean {
  const fourLegged =
    input.isQuadMek === true || input.motiveDamage !== undefined;
  const lost = legDamage(input, fourLegged).lost.length;
  if (fourLegged) return lost >= 3;
  return !input.isTripodMek && lost >= 2;
}

function legName(location: string, fourLegged: boolean): string {
  const side = itemAt(location.split('_'), 0);
  const end = !fourLegged ? '' : location.endsWith('_arm') ? 'front ' : 'rear ';
  return `${side.charAt(0).toUpperCase()}${side.slice(1)} ${end}leg`;
}
