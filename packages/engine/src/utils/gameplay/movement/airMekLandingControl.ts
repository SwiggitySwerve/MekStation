/** The control roll a LAM AirMek may owe for setting down. */
import type { IRuntimeMovementStateChangedPayload } from '@/types/gameplay';
import type { IComponentDamageState } from '@/types/gameplay';

import { ActuatorType } from '@/types/construction/MechConfigurationSystem';
import { isHeavyDutyGyro } from '@/utils/gameplay/gyroRules';

const LAM_AIRMEK_LANDING_CONTROL_REASON = 'landing with gyro or leg damage';
const LAM_AIRMEK_LANDING_CONTROL_NOT_REQUIRED_REASON =
  'Check not required for landing';
const TAC_OPS_LEG_DAMAGE_OPTION_KEY = 'tacopslegdamage';
const TAC_OPS_LEG_DAMAGE_VERBOSE_OPTION_KEY =
  'advancedgroundmovementtacopslegdamage';
const LEG_LOCATIONS = ['left_leg', 'right_leg'] as const;
const LEG_ACTUATORS = [
  ActuatorType.UPPER_LEG,
  ActuatorType.LOWER_LEG,
  ActuatorType.FOOT,
] as const;

type LegLocation = (typeof LEG_LOCATIONS)[number];
type LamAirMekLandingControlPatch = Pick<
  IRuntimeMovementStateChangedPayload,
  | 'lamAirMekLandingControlRequired'
  | 'lamAirMekLandingControlReason'
  | 'lamAirMekLandingControlModifier'
  | 'lamAirMekLandingControlModifierDetails'
  | 'lamAirMekLandingControlFallHeight'
>;

/** The damage the roll reads. */
export interface ILandingDamage {
  readonly componentDamage?: IComponentDamageState;
  readonly gyroType?: string;
  readonly destroyedLocations?: readonly string[];
  readonly optionalRules?: readonly string[];
}

const LEG_LOCATION_LABELS: Record<LegLocation, string> = {
  left_leg: 'Left Leg',
  right_leg: 'Right Leg',
};

const LEG_ACTUATOR_LABELS: Partial<Record<ActuatorType, string>> = {
  [ActuatorType.HIP]: 'Hip Actuator',
  [ActuatorType.UPPER_LEG]: 'Upper Leg Actuator',
  [ActuatorType.LOWER_LEG]: 'Lower Leg Actuator',
  [ActuatorType.FOOT]: 'Foot Actuator',
};

/** The landing fields of an AirMek's step down from `altitude` to 0. */
export function lamAirMekLandingControlPatch(
  unit: ILandingDamage,
  altitude: number,
): LamAirMekLandingControlPatch {
  const details: string[] = [];
  const gyroHits = unit.componentDamage?.gyroHits ?? 0;
  const effectiveGyroHits = Math.max(
    0,
    gyroHits - (isHeavyDutyGyro(unit.gyroType) ? 1 : 0),
  );
  let required = effectiveGyroHits > 0;
  if (required) {
    details.push('Gyro damage requires landing control roll');
  }

  let modifier = 0;
  const legDamage = lamAirMekLandingLegDamage(unit);
  required ||= legDamage.required;
  modifier += legDamage.modifier;
  details.push(...legDamage.details);

  return {
    lamAirMekLandingControlRequired: required,
    lamAirMekLandingControlReason: required
      ? LAM_AIRMEK_LANDING_CONTROL_REASON
      : LAM_AIRMEK_LANDING_CONTROL_NOT_REQUIRED_REASON,
    lamAirMekLandingControlModifier: modifier,
    lamAirMekLandingControlModifierDetails: details,
    lamAirMekLandingControlFallHeight: altitude,
  };
}

function lamAirMekLandingLegDamage(unit: ILandingDamage): {
  readonly required: boolean;
  readonly modifier: number;
  readonly details: readonly string[];
} {
  let required = false;
  let modifier = 0;
  const details: string[] = [];
  const tacOpsLegDamage = hasTacOpsLegDamageOption(unit.optionalRules);
  const locationDamage = unit.componentDamage?.actuatorsByLocation;

  for (const location of LEG_LOCATIONS) {
    if (isDestroyedLandingLeg(unit, location)) {
      required = true;
      modifier += 5;
      details.push(`${LEG_LOCATION_LABELS[location]} destroyed +5`);
      continue;
    }

    const actuators = locationDamage?.[location];
    if (!actuators) continue;

    if (actuators[ActuatorType.HIP]) {
      if (tacOpsLegDamage) {
        required = true;
        modifier += 2;
        details.push(landingActuatorDetail(location, ActuatorType.HIP, 2));
      } else {
        continue;
      }
    }

    for (const actuator of LEG_ACTUATORS) {
      if (!actuators[actuator]) continue;
      required = true;
      modifier += 1;
      details.push(landingActuatorDetail(location, actuator, 1));
    }
  }

  if (locationDamage || !unit.componentDamage) {
    return { required, modifier, details };
  }

  const globalActuators = unit.componentDamage.actuators;
  if (globalActuators[ActuatorType.HIP] && tacOpsLegDamage) {
    required = true;
    modifier += 2;
    details.push(globalLandingActuatorDetail(ActuatorType.HIP, 2));
  }
  for (const actuator of LEG_ACTUATORS) {
    if (!globalActuators[actuator]) continue;
    required = true;
    modifier += 1;
    details.push(globalLandingActuatorDetail(actuator, 1));
  }

  return { required, modifier, details };
}

function landingActuatorDetail(
  location: LegLocation,
  actuator: ActuatorType,
  modifier: number,
): string {
  return `${LEG_LOCATION_LABELS[location]} ${
    LEG_ACTUATOR_LABELS[actuator] ?? actuator
  } destroyed +${modifier}`;
}

function globalLandingActuatorDetail(
  actuator: ActuatorType,
  modifier: number,
): string {
  return `${LEG_ACTUATOR_LABELS[actuator] ?? actuator} destroyed +${modifier}`;
}

function isDestroyedLandingLeg(
  unit: ILandingDamage,
  location: LegLocation,
): boolean {
  const destroyedLocations = unit.destroyedLocations ?? [];
  const aliases =
    location === 'left_leg' ? ['leftleg', 'll'] : ['rightleg', 'rl'];
  return destroyedLocations.some((destroyedLocation) =>
    aliases.includes(normalizedLandingRuleKey(destroyedLocation)),
  );
}

function hasTacOpsLegDamageOption(
  optionalRules: readonly string[] | undefined,
): boolean {
  return (optionalRules ?? []).some((rule) => {
    const normalized = normalizedLandingRuleKey(rule);
    return (
      normalized === TAC_OPS_LEG_DAMAGE_OPTION_KEY ||
      normalized === TAC_OPS_LEG_DAMAGE_VERBOSE_OPTION_KEY
    );
  });
}

function normalizedLandingRuleKey(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, '');
}
