/** Whether a unit that did not walk there may stand in a hex. */
import type {
  IHexGrid,
  IMovementCapability,
  IUnitGameState,
} from '@/types/gameplay';

import { MovementType } from '@/types/gameplay';

import {
  getMovementStepCostBreakdown,
  movementCostContextForCapability,
} from './calculations';
import { pilotMovementFacts } from './costContext';
import { movementModeForPath } from './mode';
import { gridForForcedMovement } from './occupancy';

/** What the rules of such a place read beside the state. */
export interface IStandField {
  readonly grid: IHexGrid;
  readonly movementByUnit: Pick<
    ReadonlyMap<string, IMovementCapability>,
    'get'
  >;
}

/**
 * Why `unit` cannot be put where its `position` says, beside `units`: ground it
 * cannot stand on, or too many units there (MoveStep.java:2788-2793).
 */
export function standRefusal(
  units: Readonly<Record<string, IUnitGameState>>,
  unit: IUnitGameState,
  { grid, movementByUnit }: IStandField,
): string | undefined {
  const { id, position } = unit;
  const capability = movementByUnit.get(id);
  if (
    capability &&
    getMovementStepCostBreakdown(
      grid,
      position,
      movementModeForPath(MovementType.Walk, capability),
      undefined,
      {
        ...movementCostContextForCapability(MovementType.Walk, capability),
        ...pilotMovementFacts(unit),
      },
    ).blockedReason !== undefined
  )
    return 'That unit cannot stand in this hex';
  const full = gridForForcedMovement(grid, {
    ...units,
    [id]: unit,
  }).stackingViolator(id, position, new Set());
  return full === undefined ? undefined : 'This hex is full';
}
