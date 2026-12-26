import type { CombatLocation, IComponentDamageState } from '@/types/gameplay';

import { ActuatorType } from '@/types/construction/MechConfigurationSystem';

import { isLegLocation, legLocations, type ILegged } from './legLocations';

export type LegActuator =
  | ActuatorType.HIP
  | ActuatorType.UPPER_LEG
  | ActuatorType.LOWER_LEG
  | ActuatorType.FOOT;

const BELOW_THE_HIP: readonly LegActuator[] = [
  ActuatorType.UPPER_LEG,
  ActuatorType.LOWER_LEG,
  ActuatorType.FOOT,
];

/** The facts that decide which legs a 'Mech has lost. */
export interface ILegState {
  readonly destroyedLocations?: readonly string[];
  readonly componentDamage?: Pick<IComponentDamageState, 'breachedLocations'>;
  /** The battle plays the Core rule for breached legs. */
  readonly coreBreachedLeg?: true;
}

/**
 * Whether a leg is off, or breached under the Core house rule (MegaMek
 * 48fcb2f64 `Entity.isLocationBad`, Entity.java:4757-4762). A breached leg is
 * still there: hits go on striking it, and its armor and structure stay.
 */
export function isLegLost(unit: ILegState, leg: string): boolean {
  return (
    unit.destroyedLocations?.includes(leg) === true ||
    (unit.coreBreachedLeg === true &&
      unit.componentDamage?.breachedLocations?.includes(leg) === true)
  );
}

/** The destroyed locations, with the legs that count as lost. */
export function lostLocations(unit: ILegState & ILegged): readonly string[] {
  const destroyed = unit.destroyedLocations ?? [];
  const breached = unit.coreBreachedLeg
    ? (unit.componentDamage?.breachedLocations ?? [])
    : [];
  const legs = breached.filter(
    (location) =>
      isLegLocation(location, unit) && !destroyed.includes(location),
  );
  return legs.length > 0 ? [...destroyed, ...legs] : destroyed;
}

interface ILegDamage {
  readonly lost: readonly CombatLocation[];
  /** Destroyed actuators in the legs still attached. */
  readonly actuators: readonly {
    readonly location: CombatLocation;
    readonly actuator: LegActuator;
  }[];
}

/**
 * The leg damage that slows a 'Mech and spoils its piloting. Each leg counts on
 * its own. A lost leg stands for everything in it, and a destroyed hip for the
 * rest of its leg (MegaMek 48fcb2f64: BipedMek.java:128-141, QuadMek.java:153-167
 * and TWRulesPSR.java:98-125, without the TacOps leg damage option). With
 * `cumulative`, a hip leg's other actuators count too.
 */
export function legDamage(
  unit: ILegState & {
    readonly componentDamage?: Pick<
      IComponentDamageState,
      'actuatorsByLocation' | 'breachedLocations'
    >;
  },
  fourLegged: boolean,
  cumulative = false,
): ILegDamage {
  const legs = legLocations({ isQuad: fourLegged, isTripod: true });
  const isLost = (leg: CombatLocation) => isLegLost(unit, leg);
  return {
    lost: legs.filter(isLost),
    actuators: legs
      .filter((leg) => !isLost(leg))
      .flatMap((location) => {
        const hit = unit.componentDamage?.actuatorsByLocation?.[location];
        const hip = hit?.[ActuatorType.HIP] ? [ActuatorType.HIP as const] : [];
        const counted =
          hip.length > 0 && !cumulative
            ? hip
            : [...hip, ...BELOW_THE_HIP.filter((actuator) => hit?.[actuator])];
        return counted.map((actuator) => ({ location, actuator }));
      }),
  };
}
