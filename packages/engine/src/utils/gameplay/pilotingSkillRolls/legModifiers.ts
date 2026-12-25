import type { IUnitGameState } from '@/types/gameplay';

import { ActuatorType } from '@/types/construction/MechConfigurationSystem';
import { itemAt } from '@/utils/indexed';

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
    ? [{ name: 'Quad bonus', value: -2, source: 'quad' }]
    : input.isTripodMek
      ? [{ name: 'Tripod bonus', value: -1, source: 'tripod' }]
      : [];
  const charged = fourLegged && lost.length < 3 ? lost.slice(1) : lost;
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
