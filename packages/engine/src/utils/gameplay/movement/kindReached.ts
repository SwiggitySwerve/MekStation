/**
 * What a move cut short counts as. MegaMek 48fcb2f64 keeps the kind of the last
 * step taken, not of the order (MovePathHandler.java:3115-3117, 1235): a walk
 * while the MP used is within the walk MP, then a run, then a sprint
 * (MoveStep.java:2460-2540). Heat (HeatResolver.java:88-107), the unit's own
 * fire and fire at it all read that kind.
 */
import {
  MovementType,
  type IMovementDeclaredPayload,
  type IMovementInterruptedPayload,
} from '@/types/gameplay';

import type { IMovePricing } from './walkedMp';

import { calculateMovementHeat } from './modifiers';
import { maxMPNow } from './movingOnAfterFall';

type Declared = Pick<IMovementDeclaredPayload, 'movementType' | 'mpUsed'>;
/** How far a move had come when it stopped. */
interface IStopped {
  readonly mpSpent: number;
  readonly hexesMoved: number;
  /** MP that walk and run gain on the road driven, see `roadBonusAlong`. */
  readonly roadBonus?: number;
}
type Counted = Pick<IMovementInterruptedPayload, 'movementType' | 'heatChange'>;

/**
 * The kind reached with `mpSpent`. A jump and an evading run keep their kind.
 *
 * Own rule: so does a move that spent all its order cost. A player announces a
 * run (Total Warfare), so a run ordered over no more than the walk MP is a run,
 * also when it ends in its last hex; stopped a hex earlier it is a walk.
 * MegaMek has no announced kind and counts both as a walk.
 */
function kindReached(
  { movementType, mpUsed }: Declared,
  { mpSpent, roadBonus = 0 }: IStopped,
  { unit, capability }: IMovePricing,
): MovementType {
  const sprints = movementType === MovementType.Sprint;
  if (!capability || mpSpent >= mpUsed) return movementType;
  if (!sprints && movementType !== MovementType.Run) return movementType;
  const { walkMP, runMP } = maxMPNow(unit, capability);
  if (mpSpent <= walkMP + roadBonus) return MovementType.Walk;
  return sprints && mpSpent <= runMP + roadBonus
    ? MovementType.Run
    : movementType;
}

/** What the log records when a unit counts as moving `to`, not `from`. */
function countedAs(
  from: MovementType,
  to: MovementType,
  hexesMoved: number,
  { unit, capability }: IMovePricing,
): Counted {
  if (from === to) return {};
  // A QuadVee on its tracks makes no heat (QuadVee.java:321-343).
  const mover = capability && maxMPNow(unit, capability).legs;
  const heatChange =
    calculateMovementHeat(to, hexesMoved, mover) -
    calculateMovementHeat(from, hexesMoved, mover);
  return { movementType: to, ...(heatChange !== 0 ? { heatChange } : {}) };
}

/** What a move counts as when it stops with `mpSpent` used. */
export function countedWhenStopped(
  declared: Declared,
  stopped: IStopped,
  pricing: IMovePricing,
): Counted {
  return countedAs(
    declared.movementType,
    kindReached(declared, stopped, pricing),
    stopped.hexesMoved,
    pricing,
  );
}

/**
 * What it counts as when it skids. A skid is a kind of its own with the heat of
 * a run (MovePathHandler.java:3671, HeatResolver.java:96-98); `skiddedThisTurn`
 * holds its to-hit numbers. `fallen` is what the fall before the slide counted.
 */
export function countedWhenSkidding(
  declared: Declared,
  hexesMoved: number,
  pricing: IMovePricing,
  fallen: Counted = {},
): Counted {
  // An evading run keeps its extra heat (Mek.java:1791-1795).
  if (declared.movementType === MovementType.Evade) return {};
  return countedAs(
    fallen.movementType ?? declared.movementType,
    MovementType.Run,
    hexesMoved,
    pricing,
  );
}
