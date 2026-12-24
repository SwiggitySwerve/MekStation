import type {
  IGameState,
  IGmCorrectionAppliedPayload,
  IHexGrid,
  IUnitGameState,
} from '@/types/gameplay';

import { Facing, GameStatus } from '@/types/gameplay';

import { coordToKey } from './hexMath';
import { gridForForcedMovement } from './movement/occupancy';
import { isGroundedDropShipOccupant } from './movement/stacking';
import { getUnitOperability } from './unitOperability';

const UNCHANGED = 'Enter a value that differs from the current one.';

/** Units held to another unit, which moving alone would leave half linked. */
function isLinked(state: IGameState, unit: IUnitGameState): boolean {
  return (
    unit.grappledUnitId !== undefined ||
    unit.isSwarming === true ||
    unit.isPassenger === true ||
    unit.isMakingDFA === true ||
    unit.isMakingDisplacementAttack === true ||
    unit.targetedByDisplacementAttackerId !== undefined ||
    Object.values(state.units).some(
      (other) =>
        other.combatState?.kind === 'squad' &&
        other.combatState.state.swarmingUnitId === unit.id,
    )
  );
}

/**
 * Why a GM correction cannot be applied to this battle, or undefined when it
 * can. The preview and the engine both ask here.
 */
export function getGmCorrectionRefusal(
  state: IGameState,
  grid: IHexGrid,
  correction: IGmCorrectionAppliedPayload,
): string | undefined {
  if (state.status !== GameStatus.Active) return 'Game is not active';
  const unit = state.units[correction.unitId];
  if (!unit) return `Unit "${correction.unitId}" is not in this battle.`;
  if (!getUnitOperability(unit).onField)
    return 'This unit has left the battle.';

  if (correction.family === 'heat') {
    if (unit.combatState && unit.combatState.kind !== 'aero')
      return 'This kind of unit does not track heat.';
    if (!Number.isSafeInteger(correction.heat) || correction.heat < 0)
      return 'Heat must be a whole number, 0 or more.';
    return correction.heat === unit.heat ? UNCHANGED : undefined;
  }

  const facings: readonly unknown[] = Object.values(Facing);
  if (
    !facings.includes(correction.facing) ||
    !facings.includes(correction.secondaryFacing)
  )
    return 'Choose one of the six facings.';
  const { q, r } = correction.position;
  if (q === unit.position.q && r === unit.position.r) {
    return correction.facing === unit.facing &&
      correction.secondaryFacing === (unit.secondaryFacing ?? unit.facing)
      ? UNCHANGED
      : undefined;
  }
  const key = coordToKey(correction.position);
  if (!grid.hexes.has(key)) return `Hex ${q},${r} is not on the map.`;
  if (isLinked(state, unit))
    return 'This unit is linked to another unit and cannot be moved.';
  if (unit.isStuck) return 'This unit is stuck and cannot be moved.';
  if (isGroundedDropShipOccupant(unit))
    return 'A grounded DropShip cannot be moved.';
  const others = Object.values(state.units).filter(
    (other) => other.id !== unit.id,
  );
  return gridForForcedMovement(grid, others).hexes.get(key)?.occupantId
    ? `Another unit already holds hex ${q},${r}.`
    : undefined;
}
