/**
 * Full player-facing names for each movement mode, shared by the movement
 * composer, heat preview and solo board. Compact map badges keep their own
 * short labels (`HexCell.movementOptionSummaries.ts`).
 *
 * @spec openspec/specs/tactical-map-interface/spec.md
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

/** The full mode name, or "Move" for a value outside `MovementType`. */
export function movementTypeLabel(movementType: MovementType): string {
  return MOVEMENT_TYPE_LABEL[movementType] ?? 'Move';
}
