import { ActuatorType } from '@/types/construction/MechConfigurationSystem';
import {
  type CombatLocation,
  CriticalEffectType,
  type ICriticalEffect,
  PSRTrigger,
} from '@/types/gameplay';

import type {
  CriticalHitEvent,
  IComponentDamageState,
  ICriticalEffectOptions,
  ICriticalSlotEntry,
} from './types';

import { usesCoreLegRolls } from '../coreRules';
import {
  HIP_PSR_MODIFIER,
  FOOT_PSR_MODIFIER,
  LEG_ACTUATOR_PSR_MODIFIER,
} from './constants';

const COMBAT_LOCATIONS = new Set<string>([
  'head',
  'center_torso',
  'center_torso_rear',
  'left_torso',
  'left_torso_rear',
  'right_torso',
  'right_torso_rear',
  'left_arm',
  'right_arm',
  'left_leg',
  'right_leg',
  'center_leg',
]);

const LEG_ACTUATORS: ReadonlySet<ActuatorType | undefined> = new Set([
  ActuatorType.HIP,
  ActuatorType.UPPER_LEG,
  ActuatorType.LOWER_LEG,
  ActuatorType.FOOT,
]);

/**
 * Whether a hit on this actuator asks for a piloting roll. A quad's front legs
 * are kept as arms, so the location does not tell.
 */
export const isLegActuator = (type: ActuatorType | undefined): boolean =>
  LEG_ACTUATORS.has(type);

export function applyActuatorHit(
  slot: ICriticalSlotEntry,
  unitId: string,
  location: string,
  componentDamage: IComponentDamageState,
  events: CriticalHitEvent[],
  { optionalRules }: ICriticalEffectOptions = {},
): { effect: ICriticalEffect; updatedDamage: IComponentDamageState } {
  const actuatorType = slot.actuatorType;
  // Per audit 2026-06-09 A-6: actuator criticals are tracked both globally
  // and per combat location. The per-location map feeds hull-down entry/exit
  // pricing (MegaMek HullDownStep.java:61-82 — 1 MP plus non-hip leg
  // actuator crits, one more for hip), QuadVee conversion gates, and AirMek
  // landing control.
  const combatLocation = asCombatLocation(location);
  const updatedDamage = {
    ...componentDamage,
    actuators: {
      ...componentDamage.actuators,
      ...(actuatorType ? { [actuatorType]: true } : {}),
    },
    ...(actuatorType && combatLocation
      ? {
          actuatorsByLocation: {
            ...componentDamage.actuatorsByLocation,
            [combatLocation]: {
              ...componentDamage.actuatorsByLocation?.[combatLocation],
              [actuatorType]: true,
            },
          },
        }
      : {}),
  };

  if (isLegActuator(actuatorType)) {
    const modifier =
      actuatorType === ActuatorType.HIP
        ? HIP_PSR_MODIFIER
        : actuatorType === ActuatorType.FOOT
          ? FOOT_PSR_MODIFIER
          : LEG_ACTUATOR_PSR_MODIFIER;

    // Per `structure-psr-reason-as-discriminated-code` (PR E): the
    // crit-driven leg-actuator PSRs map onto the canonical damage-bucket
    // codes so consumers can filter / aggregate by reasonCode the same
    // way they do for runner-initiated PSRs.
    const reasonCode =
      actuatorType === ActuatorType.HIP
        ? PSRTrigger.HipActuatorDestroyed
        : actuatorType === ActuatorType.UPPER_LEG
          ? PSRTrigger.UpperLegActuatorHit
          : actuatorType === ActuatorType.LOWER_LEG
            ? PSRTrigger.LowerLegActuatorHit
            : PSRTrigger.FootActuatorHit;

    events.push({
      type: 'psr_triggered',
      payload: {
        unitId,
        reason: `${slot.componentName} destroyed`,
        additionalModifier: modifier,
        triggerSource: 'actuator_critical',
        reasonCode,
        ...(combatLocation && usesCoreLegRolls(optionalRules)
          ? { actuatorLeg: combatLocation }
          : {}),
      },
    });
  }

  return {
    effect: {
      type: CriticalEffectType.ActuatorHit,
      equipmentDestroyed: slot.componentName,
    },
    updatedDamage,
  };
}

/**
 * Canonicalizes a raw location string into a `CombatLocation` key, or null
 * when the source data isn't a mech combat location (e.g. vehicle facings).
 * Exported so the event-sourced replay reducer (`gameState/damageResolution`)
 * applies the same guard when mirroring per-location actuator damage.
 */
export function asCombatLocation(location: string): CombatLocation | null {
  return COMBAT_LOCATIONS.has(location) ? (location as CombatLocation) : null;
}
