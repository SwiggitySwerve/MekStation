/**
 * The movement modes a hosted move order offers, and the mode a draft falls
 * back to when a known capability refuses it. The single owner for the
 * order's mode list and the planner's forecast mode, so both agree.
 *
 * With no known capability every mode stays offered and the server decides.
 */
import { MovementType, type IMovementCapability } from '@/types/gameplay';
import {
  canWalkBackwards,
  mayMoveBackward,
} from '@/utils/gameplay/movement/backwardMove';
import { sprintBlockedReason } from '@/utils/gameplay/movement/sprint';

const GROUND_MODES: readonly MovementType[] = [
  MovementType.Walk,
  MovementType.Run,
];
const ALL_MODES: readonly MovementType[] = [...GROUND_MODES, MovementType.Jump];

/** Walk and Run always; Jump unless a known capability has no jump MP. */
export function offeredMovementModes(
  capability: IMovementCapability | undefined,
): readonly MovementType[] {
  return capability && capability.jumpMP <= 0 ? GROUND_MODES : ALL_MODES;
}

/** True when the shared sprint rule lets this known unit sprint. */
export function maySprint(
  capability: IMovementCapability | undefined,
  optionalRules: readonly string[] | undefined,
  stoodWithOwnOrder?: boolean,
): boolean {
  return (
    !!capability &&
    !sprintBlockedReason(capability, optionalRules, stoodWithOwnOrder)
  );
}

/** One choice in the order's mode list. */
export interface IOfferedMove {
  readonly movementType: MovementType;
  readonly backward: boolean;
}

/**
 * The offered modes, with the walk (and a Power Reverse run) also backwards,
 * and Sprint where the shared sprint rule allows it.
 */
export function offeredMoves(
  capability: IMovementCapability | undefined,
  optionalRules?: readonly string[],
  stoodWithOwnOrder?: boolean,
): readonly IOfferedMove[] {
  const modes = [
    ...offeredMovementModes(capability),
    ...(maySprint(capability, optionalRules, stoodWithOwnOrder)
      ? [MovementType.Sprint]
      : []),
  ];
  return modes.flatMap((movementType) => [
    { movementType, backward: false },
    ...(goesBackward(movementType, capability)
      ? [{ movementType, backward: true }]
      : []),
  ]);
}

/**
 * Whether the mode may be declared backwards: a walk, or the run of a unit
 * with Power Reverse.
 */
export function goesBackward(
  movementType: MovementType,
  capability: IMovementCapability | undefined,
): boolean {
  if (!capability) return movementType === MovementType.Walk;
  return (
    mayMoveBackward(capability, movementType) && canWalkBackwards(capability)
  );
}

/** True when a drafted Jump is refused by a known jetless capability. */
export function isJumpRefused(
  requested: MovementType,
  capability: IMovementCapability | undefined,
): boolean {
  return (
    requested === MovementType.Jump &&
    !offeredMovementModes(capability).includes(MovementType.Jump)
  );
}

/** The drafted mode, or Walk when a known capability refuses its Jump. */
export function offeredMovementType(
  requested: MovementType,
  capability: IMovementCapability | undefined,
): MovementType {
  return isJumpRefused(requested, capability) ? MovementType.Walk : requested;
}
