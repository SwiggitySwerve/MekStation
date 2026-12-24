/**
 * Full player-facing names for each movement mode, shared by the movement
 * composer, heat preview and solo board. Compact map badges keep their own
 * short labels (`HexCell.movementOptionSummaries.ts`).
 */

import { MovementType } from '@/types/gameplay';

export const MOVEMENT_TYPE_LABEL: Readonly<Record<MovementType, string>> = {
  [MovementType.Stationary]: 'Stationary',
  [MovementType.Walk]: 'Walk',
  [MovementType.Run]: 'Run',
  [MovementType.Sprint]: 'Sprint',
  [MovementType.Evade]: 'Evade',
  [MovementType.Jump]: 'Jump',
};

/** The walk that keeps the unit's front to the hexes it leaves. */
export const WALK_BACKWARDS_LABEL = 'Walk Backwards';

/** The name of a mode declared backwards: a walk, or a run with Power Reverse. */
export function backwardLabel(movementType: MovementType): string {
  return movementType === MovementType.Run
    ? 'Run Backwards'
    : WALK_BACKWARDS_LABEL;
}

/** The full mode name, or "Move" for a value outside `MovementType`. */
export function movementTypeLabel(movementType: MovementType): string {
  return MOVEMENT_TYPE_LABEL[movementType] ?? 'Move';
}
