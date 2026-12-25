import { getHeatMovementPenalty } from '@/constants/heat';
import {
  MovementType,
  type IEnvironmentalConditions,
  type IMovementCapability,
} from '@/types/gameplay';
import { isTSMActive } from '@/types/validation/HeatManagement';
import { calculateMechRunMP } from '@/utils/construction/mechMovement';
import { calculateRunMP } from '@/utils/construction/movementCalculations';

import { scaleMovementPoints } from '../environmentalModifiers';
import { mayMoveBackward } from './backwardMove';
import { isMinimalGroundMover, walkMPInConditions } from './costContext';

export { calculateRunMP };

/**
 * Calculate TacOps Sprint MP from walking MP.
 * Base Sprint MP = walk MP * 2.
 */
function calculateSprintMP(walkMP: number): number {
  return walkMP * 2;
}

/** MP hardened leg armor takes off running and sprinting (Mek.java:1761,1816). */
function hardenedLegPenalty(capability: IMovementCapability): number {
  return capability.hardenedLegArmor === true ? 1 : 0;
}

export function getSprintMPForCapability(
  capability: IMovementCapability,
): number {
  return (
    capability.sprintMP ??
    Math.max(
      0,
      calculateSprintMP(capability.walkMP) - hardenedLegPenalty(capability),
    )
  );
}

/**
 * Create movement capability from base values.
 */
export function createMovementCapability(
  walkMP: number,
  jumpMP: number = 0,
): IMovementCapability {
  return {
    walkMP,
    runMP: calculateRunMP(walkMP),
    jumpMP,
  };
}

function normalizePartialWingJumpBonus(
  partialWingJumpBonus: number | undefined,
): number {
  if (
    typeof partialWingJumpBonus !== 'number' ||
    !Number.isFinite(partialWingJumpBonus)
  ) {
    return 0;
  }
  return Math.max(0, Math.floor(partialWingJumpBonus));
}

/**
 * Apply an explicit Partial Wing jump bonus to a movement capability. MegaMek
 * only applies the wing bonus when the Mek already has positive jump MP.
 */
export function applyPartialWingJumpBonus(
  capability: IMovementCapability,
  partialWingJumpBonus: number | undefined,
): IMovementCapability {
  const bonus = normalizePartialWingJumpBonus(partialWingJumpBonus);
  if (bonus <= 0 || capability.jumpMP <= 0) {
    return capability;
  }

  return {
    ...capability,
    jumpMP: capability.jumpMP + bonus,
    partialWingJumpBonus: bonus,
  };
}

/**
 * What is left of a partial wing's jump bonus in thinner air: 1 less in a thin
 * atmosphere for every weight class, nothing in trace or vacuum
 * (Mek.java:1939-1968).
 */
export function partialWingJumpBonusInAtmosphere(
  bonus: number | undefined,
  atmosphere: IEnvironmentalConditions['atmosphere'] | undefined,
): number {
  const whole = normalizePartialWingJumpBonus(bonus);
  if (atmosphere === 'trace' || atmosphere === 'vacuum') return 0;
  return atmosphere === 'thin' ? Math.max(0, whole - 1) : whole;
}

/**
 * Apply destroyed jump jets before optional jump enhancers. A jump-jet critical
 * removes one point of base jump MP; once all base jump capability is gone,
 * effects like Partial Wing cannot create a jump move on their own.
 */
export function applyJumpJetCriticalDamage(
  capability: IMovementCapability,
  jumpJetsDestroyed: number | undefined,
): IMovementCapability {
  if (
    typeof jumpJetsDestroyed !== 'number' ||
    !Number.isFinite(jumpJetsDestroyed) ||
    jumpJetsDestroyed <= 0
  ) {
    return capability;
  }

  return {
    ...capability,
    jumpMP: Math.max(0, capability.jumpMP - Math.floor(jumpJetsDestroyed)),
  };
}

/**
 * Apply explicit active MASC/Supercharger run and sprint MP. MegaMek derives
 * boosted MP from the already-effective walk MP: one active booster doubles
 * run MP and raises sprint MP to ceil(walk MP * 2.5); both active boosters
 * produce ceil(walk MP * 2.5) run MP and walk MP * 3 sprint MP. Hardened leg
 * armor then takes 1 off both. Applying it again changes nothing: the figures
 * come from walk MP, and the unboosted run MP is kept from the first time.
 */
export function applyActiveMPBoosters(
  capability: IMovementCapability,
  activeMASC: boolean | undefined,
  activeSupercharger: boolean | undefined,
): IMovementCapability {
  const hasMASC = activeMASC === true;
  const hasSupercharger = activeSupercharger === true;
  if (!hasMASC && !hasSupercharger) {
    return capability;
  }

  const runMP = calculateMechRunMP(capability.walkMP, {
    masc: hasMASC,
    supercharger: hasSupercharger,
    hardenedArmor: capability.hardenedLegArmor,
  });
  const boostedSprintMP =
    hasMASC && hasSupercharger
      ? capability.walkMP * 3
      : Math.ceil(capability.walkMP * 2.5);
  const sprintMP = Math.max(
    0,
    boostedSprintMP - hardenedLegPenalty(capability),
  );

  return {
    ...capability,
    runMP,
    sprintMP,
    unboostedRunMP: getUnboostedRunMP(capability),
  };
}

/** Run MP without boosters: all a unit may spend while evading (MoveStep.java:2510-2513). */
export function getUnboostedRunMP(capability: IMovementCapability): number {
  return capability.unboostedRunMP ?? capability.runMP;
}

/**
 * Re-derive run MP from a heat-adjusted walk MP, preserving the run/walk
 * formula family the capability encodes.
 */
function deriveRunMPFromAdjustedWalk(
  capability: IMovementCapability,
  adjustedWalkMP: number,
): number {
  const penalty = hardenedLegPenalty(capability);
  if (penalty > 0) {
    const unarmored = {
      ...capability,
      runMP: capability.runMP + penalty,
      hardenedLegArmor: false,
    };
    return Math.max(
      0,
      deriveRunMPFromAdjustedWalk(unarmored, adjustedWalkMP) - penalty,
    );
  }
  const { walkMP, runMP } = capability;
  if (runMP === calculateRunMP(walkMP)) return calculateRunMP(adjustedWalkMP);
  if (runMP === walkMP * 2) return adjustedWalkMP * 2;
  if (runMP === Math.ceil(walkMP * 2.5)) {
    return Math.ceil(adjustedWalkMP * 2.5);
  }
  if (runMP === walkMP) return adjustedWalkMP;
  return Math.max(
    0,
    calculateRunMP(adjustedWalkMP) + (runMP - calculateRunMP(walkMP)),
  );
}

/**
 * Re-derive sprint MP from a heat-adjusted walk MP, preserving the
 * sprint/walk formula family the capability encodes.
 */
function deriveSprintMPFromAdjustedWalk(
  capability: IMovementCapability,
  adjustedWalkMP: number,
): number {
  const penalty = hardenedLegPenalty(capability);
  if (penalty > 0) {
    const unarmored = {
      ...capability,
      sprintMP: getSprintMPForCapability(capability) + penalty,
      hardenedLegArmor: false,
    };
    return Math.max(
      0,
      deriveSprintMPFromAdjustedWalk(unarmored, adjustedWalkMP) - penalty,
    );
  }
  const { walkMP } = capability;
  const sprintMP = getSprintMPForCapability(capability);
  // A destroyed hip holds the sprint at the running MP.
  if (sprintMP === capability.runMP) {
    return deriveRunMPFromAdjustedWalk(capability, adjustedWalkMP);
  }
  if (sprintMP === calculateSprintMP(walkMP)) {
    return calculateSprintMP(adjustedWalkMP);
  }
  if (sprintMP === Math.ceil(walkMP * 2.5)) {
    return Math.ceil(adjustedWalkMP * 2.5);
  }
  if (sprintMP === walkMP * 3) return adjustedWalkMP * 3;
  return Math.max(
    0,
    calculateSprintMP(adjustedWalkMP) + (sprintMP - calculateSprintMP(walkMP)),
  );
}

/**
 * Get the maximum MP available for a movement type.
 */
export function getMaxMP(
  capability: IMovementCapability,
  movementType: MovementType,
  heatPenalty: number = 0,
): number {
  if (capability.walkOnly && movementType !== MovementType.Walk) return 0;
  // A walk goes backwards, or a run with Power Reverse; a WiGE never does
  // (MoveStep.java:4085).
  if (
    capability.backward &&
    (!mayMoveBackward(capability, movementType) ||
      capability.movementMode === 'wige')
  ) {
    return 0;
  }
  if (movementType === MovementType.Walk && isMinimalGroundMover(capability)) {
    return 1;
  }
  const gravity = capability.gravity ?? 1;
  const lost = capability.conditionsMPLost ?? 0;
  if (
    heatPenalty <= 0 &&
    gravity === 1 &&
    !lost &&
    !capability.windJumpMPLost &&
    !capability.atmosphere
  ) {
    return getRawMaxMP(capability, movementType);
  }

  // Heat and the battle's air and temperature first, then gravity; running and sprinting follow the walking MP
  // (MegaMek 48fcb2f64 BipedMek.java:170-223, Mek.java:1871-1873).
  const adjustedWalkMP = walkMPInConditions(capability, heatPenalty);
  switch (movementType) {
    case MovementType.Stationary:
      return 0;
    case MovementType.Walk:
      return adjustedWalkMP;
    case MovementType.Run:
      return Math.max(
        0,
        deriveRunMPFromAdjustedWalk(capability, adjustedWalkMP),
      );
    case MovementType.Evade:
      return Math.max(
        0,
        deriveRunMPFromAdjustedWalk(
          { ...capability, runMP: getUnboostedRunMP(capability) },
          adjustedWalkMP,
        ),
      );
    case MovementType.Sprint:
      return Math.max(
        0,
        deriveSprintMPFromAdjustedWalk(capability, adjustedWalkMP),
      );
    case MovementType.Jump: {
      // Mek.java:1952-1967: thin air leaves a partial wing less lift.
      const wing = capability.partialWingJumpBonus ?? 0;
      const wingLost =
        wing - partialWingJumpBonusInAtmosphere(wing, capability.atmosphere);
      const lifted = scaleMovementPoints(
        Math.max(0, capability.jumpMP - wingLost),
        gravity,
      );
      return Math.max(0, lifted - (capability.windJumpMPLost ?? 0));
    }
    default:
      return 0;
  }
}

export function getRawMaxMP(
  capability: IMovementCapability,
  movementType: MovementType,
): number {
  switch (movementType) {
    case MovementType.Stationary:
      return 0;
    case MovementType.Walk:
      return capability.walkMP;
    case MovementType.Run:
      return capability.runMP;
    case MovementType.Evade:
      return getUnboostedRunMP(capability);
    case MovementType.Sprint:
      return getSprintMPForCapability(capability);
    case MovementType.Jump:
      return capability.jumpMP;
    default:
      return 0;
  }
}

/** Walking MP active Triple Strength Myomer adds (BipedMek.java:200). */
const TSM_WALK_MP_BONUS = 2;

/**
 * Walk MP at a heat level, with or without standard Triple Strength Myomer. The
 * customizer previews with this; a battle unit gets the bonus from
 * `resolveRuntimeMovementCapability`.
 */
export function getEffectiveWalkMP(
  baseWalkMP: number,
  currentHeat: number,
  hasTSM: boolean,
): number {
  const tsmBonus = hasTSM && isTSMActive(currentHeat) ? TSM_WALK_MP_BONUS : 0;
  const heatPenalty = getHeatMovementPenalty(currentHeat);
  return Math.max(0, baseWalkMP + tsmBonus - heatPenalty);
}

/**
 * Add Triple Strength Myomer's walking MP, with run and sprint MP recomputed
 * from the new walk MP. `resolveRuntimeMovementCapability` owns when it applies.
 */
export function withTripleStrengthMyomerWalkMP(
  capability: IMovementCapability,
): IMovementCapability {
  return {
    ...withWalkMP(capability, capability.walkMP + TSM_WALK_MP_BONUS),
    tsmWalkBonus: TSM_WALK_MP_BONUS,
  };
}

/** The movement capability after the heat MP penalty. */
export function getHeatAdjustedMovementCapability(
  capability: IMovementCapability,
  currentHeat: number,
): IMovementCapability {
  return withWalkMP(
    capability,
    getEffectiveWalkMP(capability.walkMP, currentHeat, false),
  );
}

/** The capability at another walk MP, with run and sprint MP to match. */
export function withWalkMP(
  capability: IMovementCapability,
  walkMP: number,
): IMovementCapability {
  return {
    ...capability,
    walkMP,
    runMP: Math.max(0, deriveRunMPFromAdjustedWalk(capability, walkMP)),
    ...(capability.sprintMP !== undefined
      ? {
          sprintMP: Math.max(
            0,
            deriveSprintMPFromAdjustedWalk(capability, walkMP),
          ),
        }
      : {}),
  };
}
