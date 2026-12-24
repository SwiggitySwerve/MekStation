import type { CombatLocation, IComponentDamageState } from '@/types/gameplay';

import { ActuatorType } from '@/types/construction/MechConfigurationSystem';

const TWO_OR_THREE_LEGS: readonly CombatLocation[] = [
  'left_leg',
  'right_leg',
  'center_leg',
];
/** A four-legged 'Mech keeps its front legs in the arm locations. */
const FOUR_LEGS: readonly CombatLocation[] = [
  'left_leg',
  'right_leg',
  'left_arm',
  'right_arm',
];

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
  unit: {
    readonly destroyedLocations?: readonly string[];
    readonly componentDamage?: Pick<
      IComponentDamageState,
      'actuatorsByLocation'
    >;
  },
  fourLegged: boolean,
  cumulative = false,
): ILegDamage {
  const legs = fourLegged ? FOUR_LEGS : TWO_OR_THREE_LEGS;
  const isLost = (leg: CombatLocation) =>
    unit.destroyedLocations?.includes(leg) ?? false;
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
