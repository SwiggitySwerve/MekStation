import type {
  IActuatorDamage,
  IIndirectFire,
  ISecondaryTarget,
  IToHitModifierDetail,
  IUnitGameState,
} from '@/types/gameplay';

import { DEFAULT_HOUSE_RULES } from '@/types/gameplay/HouseRules';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { plural } from '@/utils/formatting/plural';

import { gunneryFatigueModifier } from '../crewFatigue';
import { gunnerModifier } from '../crewSeats';
import {
  sensorDamage,
  SENSORS_DESTROYED,
  type ISensorFacts,
} from '../sensorDamage';
import { getSharpshooterBonus } from '../spaModifiers';

/**
 * MegaMek 48fcb2f64, ComputeAttackerToHitMods.java:425-441 and
 * Tank.java:619-624. Standard aerospace uses actual crew hits. The optional
 * capital fighter scale (Entity.java:14290-14309) is not represented here.
 */
export function rangedCrewHitModifiers(
  unit: Parameters<typeof gunneryFatigueModifier>[0] &
    Pick<
      IUnitGameState,
      'pilotWounds' | 'convertedThisTurn' | 'crewType' | 'crewSeats'
    >,
): readonly IToHitModifierDetail[] {
  const hits = [
    ...crewHitModifiers(unit),
    ...gunnerSeatModifiers(unit),
    ...conversionModifiers(unit),
  ];
  if (!gunneryFatigueModifier(unit)) return hits;
  return [
    ...hits,
    {
      name: 'Pilot Fatigue',
      value: 1,
      source: 'other',
      description: 'The crew is fatigued: +1',
    },
  ];
}

function gunnerSeatModifiers(
  unit: Parameters<typeof gunnerModifier>[0],
): readonly IToHitModifierDetail[] {
  const value = gunnerModifier(unit);
  if (value === 0) return [];
  return [
    value < 0
      ? {
          name: 'Dual Cockpit',
          value,
          source: 'other',
          description: `Dedicated gunner: ${value}`,
        }
      : {
          name: 'Gunner Out',
          value,
          source: 'other',
          description: `Someone else fires the guns: +${value}`,
        },
  ];
}

/** A QuadVee or LAM that changed mode (ComputeAttackerToHitMods.java:191-199). */
function conversionModifiers(
  unit: Pick<IUnitGameState, 'convertedThisTurn'>,
): readonly IToHitModifierDetail[] {
  if (!unit.convertedThisTurn) return [];
  return [
    {
      name: 'Converting',
      value: 3,
      source: 'other',
      description: 'The attacker changed its mode this turn: +3',
    },
  ];
}

/** The penalty for the crew's own hits, on units that take one. */
function crewHitModifiers(
  unit: Pick<IUnitGameState, 'combatState' | 'pilotWounds'>,
): readonly IToHitModifierDetail[] {
  const combat = unit.combatState;
  if (combat?.kind === 'aero' && unit.pilotWounds > 0) {
    return [
      {
        name: 'Aerospace Pilot Hits',
        value: unit.pilotWounds,
        source: 'other',
        description: `Aerospace pilot has taken ${plural(unit.pilotWounds, 'hit')}`,
      },
    ];
  }
  if (combat?.kind === 'vehicle' && combat.state.motive.commanderHits > 0) {
    const copilot = combat.state.motionType === GroundMotionType.VTOL;
    return [
      {
        name: copilot ? 'Copilot Hit' : 'Commander Hit',
        value: 1,
        source: 'other',
        description: copilot
          ? 'VTOL copilot injured'
          : 'Vehicle commander injured',
      },
    ];
  }
  return [];
}

export function calculateProneModifier(
  targetProne: boolean,
  range: number,
): IToHitModifierDetail | null {
  if (!targetProne) {
    return null;
  }

  const value = range <= 1 ? -2 : 1;
  return {
    name: 'Target Prone',
    value,
    source: 'other',
    description:
      range <= 1
        ? 'Target prone at close range: -2'
        : 'Target prone at range: +1',
  };
}

/** -4, or +3 for a shot aimed at the head (Compute.java:1272-1290). */
export function calculateImmobileModifier(
  immobile: boolean,
  aimedAtHead = false,
): IToHitModifierDetail | null {
  if (!immobile) {
    return null;
  }
  if (aimedAtHead) {
    return {
      name: 'Aimed at Head',
      value: 3,
      source: 'other',
      description: 'Aimed at the head of an immobile target: +3',
    };
  }

  return {
    name: 'Target Immobile',
    value: -4,
    source: 'other',
    description: 'Target is immobile: -4',
  };
}

export function calculatePilotWoundModifier(
  pilotWounds: number,
  penalty = DEFAULT_HOUSE_RULES.rangedPenaltyPerWound,
): IToHitModifierDetail | null {
  if (pilotWounds <= 0 || penalty === 0) {
    return null;
  }

  return {
    name: 'Pilot Wounds',
    value: pilotWounds,
    source: 'other',
    description: `Pilot has ${pilotWounds} wound${pilotWounds > 1 ? 's' : ''}: +${pilotWounds}`,
  };
}

export function calculateSecondaryTargetModifier(
  secondaryTarget: ISecondaryTarget,
): IToHitModifierDetail | null {
  if (!secondaryTarget.isSecondary) {
    return null;
  }

  const value = secondaryTarget.inFrontArc ? 1 : 2;
  return {
    name: 'Secondary Target',
    value,
    source: 'other',
    description: secondaryTarget.inFrontArc
      ? 'Secondary target (front arc): +1'
      : 'Secondary target (other arc): +2',
  };
}

export function calculateSensorDamageModifier(
  attacker: ISensorFacts,
): IToHitModifierDetail | null {
  const { hits, toHitModifier } = sensorDamage(attacker);
  if (toHitModifier === 0) return null;

  return {
    name: 'Sensor Damage',
    value: toHitModifier,
    source: 'damage',
    description:
      toHitModifier === Infinity
        ? SENSORS_DESTROYED
        : `${hits} sensor hit${hits > 1 ? 's' : ''}: +${toHitModifier}`,
  };
}

/**
 * A destroyed shoulder stands for the rest of its arm (MegaMek 48fcb2f64
 * Compute.java:2574-2584). Total Warfare charges +1 for each of the other two
 * (TWRulesTarget.java:118-127); the Core rules count only the upper arm.
 */
export function calculateActuatorDamageModifier(
  arm: IActuatorDamage | undefined,
): IToHitModifierDetail | null {
  const parts = arm?.shoulderDestroyed
    ? [{ name: 'shoulder', value: 4 }]
    : [
        ...(arm?.upperArmDestroyed ? [{ name: 'upper arm', value: 1 }] : []),
        ...(arm?.lowerArmDestroyed ? [{ name: 'lower arm', value: 1 }] : []),
      ];
  if (parts.length === 0) return null;

  const value = parts.reduce((sum, part) => sum + part.value, 0);
  return {
    name: 'Actuator Damage',
    value,
    source: 'damage',
    description: `Arm actuator damage (${parts
      .map((part) => `${part.name} +${part.value}`)
      .join(', ')}): +${value}`,
  };
}

/** `criticals` comes from `protoArmCriticalsByWeapon`. */
export function calculateProtoArmModifier(
  criticals: number | undefined,
): IToHitModifierDetail | null {
  if (!criticals) return null;
  return {
    name: 'Arm Damage',
    value: criticals,
    source: 'damage',
    description: `${criticals} arm critical${criticals > 1 ? 's' : ''}: +${criticals}`,
  };
}

/** A shield on the firing arm (ComputeAttackerToHitMods.java:304-307). */
export function calculateShieldModifier(
  value: number | undefined,
): IToHitModifierDetail | null {
  if (!value) return null;
  return {
    name: 'Shield',
    value,
    source: 'equipment',
    description: `Shield on the firing arm: +${value}`,
  };
}

/** ComputeAeroAttackerToHitMods.java:293-295. */
export function calculateOutOfControlModifier(
  outOfControl: boolean | undefined,
): IToHitModifierDetail | null {
  if (!outOfControl) return null;
  return {
    name: 'Attacker Out of Control',
    value: 2,
    source: 'other',
    description: 'Aircraft is out of control: +2',
  };
}

/** ComputeAeroAttackerToHitMods.java:301-319. */
export function calculateAircraftSystemModifiers(
  hits: { readonly sensor: number; readonly fcs: number } | undefined,
): readonly IToHitModifierDetail[] {
  const { sensor = 0, fcs = 0 } = hits ?? {};
  const modifier = (name: string, value: number): IToHitModifierDetail => ({
    name,
    value,
    source: 'other',
    description: `${name}: +${value}`,
  });
  return [
    ...(sensor > 0 ? [modifier('Sensor Damage', sensor > 2 ? 5 : sensor)] : []),
    ...(fcs > 0 ? [modifier('Fire Control Damage', fcs * 2)] : []),
  ];
}

/** `value` depends on the unit's legs (`proneFireModifier`). */
export function calculateAttackerProneModifier(
  attackerProne: boolean,
  value = 2,
): IToHitModifierDetail | null {
  if (!attackerProne || value === 0) {
    return null;
  }

  return {
    name: 'Attacker Prone',
    value,
    source: 'other',
    description: `Attacker is prone: +${value}`,
  };
}

export function calculateSpottingAttackerModifier(
  isSpotting?: boolean,
): IToHitModifierDetail | null {
  if (!isSpotting) {
    return null;
  }

  return {
    name: 'Attacker Spotting',
    value: 1,
    source: 'other',
    description: 'Attacker is spotting for indirect fire: +1',
  };
}

export function calculateIndirectFireModifier(
  indirectFire: IIndirectFire,
): IToHitModifierDetail | null {
  if (!indirectFire.isIndirect) {
    return null;
  }

  const value = indirectFire.spotterWalked ? 2 : 1;
  return {
    name: 'Indirect Fire',
    value,
    source: 'other',
    description: indirectFire.spotterWalked
      ? 'Indirect fire (+1) + spotter walked (+1): +2'
      : 'Indirect fire: +1',
  };
}

interface ICalledShotModifierInput {
  readonly calledShot: boolean;
  readonly teammateCalledShot?: boolean;
  readonly abilities?: readonly string[];
  readonly applyLocalAbilityReduction?: boolean;
}

/**
 * MekStation rule, not in MegaMek: a teammate who can see the target removes
 * the +3 for a called shot.
 */
export function calculateCalledShotModifier(
  input: ICalledShotModifierInput | boolean,
  ...legacy:
    | []
    | [
        teammateCalledShot?: boolean,
        abilities?: readonly string[],
        applyLocalAbilityReduction?: boolean,
      ]
): IToHitModifierDetail | null {
  const [teammateCalledShot, abilities, applyLocalAbilityReduction] =
    legacy as [
      boolean | undefined,
      readonly string[] | undefined,
      boolean | undefined,
    ];
  const calledShotInput =
    typeof input !== 'boolean'
      ? input
      : {
          calledShot: input,
          teammateCalledShot,
          abilities,
          applyLocalAbilityReduction,
        };

  if (!calledShotInput.calledShot) {
    return null;
  }

  if (calledShotInput.teammateCalledShot) {
    return {
      name: 'Called Shot',
      value: 0,
      source: 'other',
      description: 'Called shot (teammate spotter): +0',
    };
  }

  const calledShotReduction =
    (calledShotInput.applyLocalAbilityReduction ?? true)
      ? -(calledShotInput.abilities
          ? getSharpshooterBonus(calledShotInput.abilities)
          : 0)
      : 0;
  const value = 3 - calledShotReduction;

  return {
    name: 'Called Shot',
    value,
    source: 'other',
    description:
      calledShotReduction > 0
        ? `Called shot (Sharpshooter): +${value}`
        : `Called shot: +${value}`,
  };
}
