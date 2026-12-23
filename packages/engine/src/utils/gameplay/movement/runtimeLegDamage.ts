/**
 * What leg damage leaves of a 'Mech's movement. Only
 * `resolveRuntimeMovementCapability` calls these.
 */
import type { IMovementCapability, IUnitGameState } from '@/types/gameplay';

import { ActuatorType } from '@/types/construction/MechConfigurationSystem';

import { legDamage } from '../legDamage';
import { withWalkMP } from './movementCapability';

function isFourLegged(
  unit: IUnitGameState,
  capability: IMovementCapability,
): boolean {
  return (
    unit.isQuad === true || capability.unitHeightProfile?.kind === 'quadvee'
  );
}

/** Lost legs, destroyed hips and the other destroyed leg actuators. */
function countedLegDamage(
  unit: IUnitGameState,
  capability: IMovementCapability,
) {
  const { lost, actuators } = legDamage(unit, isFourLegged(unit, capability));
  const hips = actuators.filter(
    ({ actuator }) => actuator === ActuatorType.HIP,
  ).length;
  return { lost: lost.length, hips, others: actuators.length - hips };
}

/**
 * Take leg damage off the walking MP (MegaMek 48fcb2f64, Total Warfare rules).
 * Two or three legs: one lost leaves 1 MP and two leave none; otherwise one hip
 * halves the MP, rounded up, and two leave none (BipedMek.java:143-155,
 * TripodMek.java:182-194, TWRulesUnits.getMekMPReduction). Four legs: one lost
 * costs 1 MP, two leave 1 and three leave none, and each hip halves the rest
 * (TWRulesUnits.reduceQuadWalkMP). Every other actuator then costs 1. A QuadVee
 * on its wheels or tracks ignores actuators and loses a quarter of its MP with
 * each leg (QuadVee.getCruiseMP). What it took off is recorded, so resolving a
 * capability again changes nothing.
 */
export function withLegDamage(
  unit: IUnitGameState,
  capability: IMovementCapability,
  onWheelsOrTracks: boolean,
): IMovementCapability {
  if (capability.legDamageWalkMP !== undefined) return capability;
  const { walkMP } = capability;
  const { lost, hips, others } = countedLegDamage(unit, capability);
  if (lost + hips + others === 0) return capability;

  let left = walkMP;
  if (onWheelsOrTracks) {
    left -= Math.floor((walkMP * lost) / 4);
  } else if (isFourLegged(unit, capability)) {
    if (lost > 0) left = lost === 1 ? walkMP - 1 : lost === 2 ? 1 : 0;
    for (let hip = 0; hip < hips; hip++) left = Math.ceil(left / 2);
    left -= others;
  } else {
    if (lost > 0) left = lost === 1 ? 1 : 0;
    else if (hips > 0) left = hips === 1 ? Math.ceil(walkMP / 2) : 0;
    left -= others;
  }
  left = Math.max(0, Math.min(walkMP, left));
  return { ...withWalkMP(capability, left), legDamageWalkMP: walkMP - left };
}

/**
 * Leg damage also limits the faster moves, whatever booster is running: with a
 * lost leg, or two of four, a 'Mech runs no further than it walks
 * (TWRulesMovement.getMekRunMP), and a destroyed hip stops a sprint at the
 * running MP (Mek.java:1799-1801).
 */
export function withLegDamageRunLimits(
  unit: IUnitGameState,
  capability: IMovementCapability,
): IMovementCapability {
  const { lost, hips } = countedLegDamage(unit, capability);
  const cannotRun = lost > (isFourLegged(unit, capability) ? 1 : 0);
  if (!cannotRun && hips === 0) return capability;
  const { walkMP } = capability;
  const limited = cannotRun
    ? {
        ...capability,
        runMP: walkMP,
        ...(capability.unboostedRunMP !== undefined
          ? { unboostedRunMP: walkMP }
          : {}),
      }
    : capability;
  return hips > 0 ? { ...limited, sprintMP: limited.runMP } : limited;
}
