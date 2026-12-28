/** Fixtures shared by the movement-intent suites. */
import {
  appendWaypointReducer,
  intentToMovementDeclaration,
  type IBudgetProjectionContext,
} from '@/lib/battle-session/planning/movementIntent';
import { resolveWaypointClick } from '@/lib/battle-session/planning/movementIntentRoutes';
import { createTacticalMapUnitState } from '@/testing/tactical-map.fixture-helpers';
import {
  Facing,
  GameSide,
  MovementType,
  type IHexCoordinate,
  type IHexGrid,
  type ILocomotionLeg,
  type IMovementCapability,
  type IMovementIntentState,
  type IUnitGameState,
} from '@/types/gameplay';
import { validateCommittedMovement } from '@/utils/gameplay/movement/commitValidation';

/** WVR-6R: Walk 5 / Run 8 / Jump 5. */
export const wolverine: IMovementCapability = {
  walkMP: 5,
  runMP: 8,
  jumpMP: 5,
  movementMode: 'walk',
  movementHeatProfile: 'mek',
};

export function groundLeg(
  from: IHexCoordinate,
  path: readonly IHexCoordinate[],
  mpCost: number,
): ILocomotionLeg {
  return {
    from: { hex: from, facingChange: 0 },
    to: { hex: path[path.length - 1], facingChange: 0 },
    path,
    mpCost,
  };
}

/** An upright, unlocked unit at the origin, facing North. */
export function stationaryUnit(
  overrides: Partial<IUnitGameState> = {},
): IUnitGameState {
  return createTacticalMapUnitState({
    id: 'unit-a',
    side: GameSide.Player,
    position: { q: 0, r: 0 },
    facing: Facing.North,
    prone: false,
    hullDown: false,
    ...overrides,
  });
}

export function budgetCtx(
  unit: IUnitGameState,
  capability: IMovementCapability,
): IBudgetProjectionContext {
  return {
    capability,
    currentHeat: unit.heat,
    movementHeatProfile: capability.movementHeatProfile,
    unit,
    unitId: unit.id,
  };
}

/** `budgetCtx` for the Wolverine. */
export const budgetContext = (unit: IUnitGameState): IBudgetProjectionContext =>
  budgetCtx(unit, wolverine);

export function baseParams(
  intent: IMovementIntentState,
  unit: IUnitGameState,
  grid: IHexGrid,
) {
  return {
    intent,
    unit,
    unitId: unit.id,
    capability: wolverine,
    grid,
    budgetContext: budgetContext(unit),
    routeCache: new Map(),
    environmentalConditions: undefined,
    optionalRules: [],
  };
}

export function click(
  intent: IMovementIntentState,
  unit: IUnitGameState,
  grid: IHexGrid,
  hex: IHexCoordinate,
): IMovementIntentState {
  const result = resolveWaypointClick({
    ...baseParams(intent, unit, grid),
    clickedHex: hex,
  });
  if (result.kind !== 'append') {
    throw new Error(`expected an appended leg, got ${result.kind}`);
  }
  return appendWaypointReducer(intent, result.leg, result.finalFacing);
}

/** What Lock In does with the composed route under `mode`. */
export function lockIn(
  intent: IMovementIntentState,
  unit: IUnitGameState,
  grid: IHexGrid,
  mode: MovementType,
) {
  const declaration = intentToMovementDeclaration(
    intent,
    mode,
    unit.position,
    unit.facing,
  );
  if (!declaration) throw new Error('no declaration');
  return validateCommittedMovement({
    grid,
    unit,
    to: declaration.destination,
    facing: declaration.facing,
    movementType: declaration.movementType,
    capability: wolverine,
    path: declaration.path,
    optionalRules: [],
  });
}
