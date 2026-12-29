import type { IRecordSheetLocationRow } from './recordSheetLiveFacts';

import { SHEET_TONE } from './RecordSheetPanels.styles';

export function pointsLost(current?: number, max?: number): boolean {
  return current !== undefined && max !== undefined && current < max;
}

/** Rank only the readings already available on the player's sheet. */
export function damagedLocation(row: IRecordSheetLocationRow): boolean {
  return (
    row.destroyed ||
    pointsLost(row.armor, row.maxArmor) ||
    pointsLost(row.rearArmor, row.maxRearArmor) ||
    pointsLost(row.structure, row.maxStructure)
  );
}

/**
 * Tone for a remaining/max readout on the dark tactical record sheet:
 * intact values stay pale, and damage warms through amber and orange to
 * coral as the location is stripped.
 */
export function getStatusColor(remaining: number, max: number): string {
  const percent = max > 0 ? (remaining / max) * 100 : 0;
  if (percent <= 25) return SHEET_TONE.coral;
  if (percent <= 50) return SHEET_TONE.orange;
  if (percent <= 75) return SHEET_TONE.amber;
  return SHEET_TONE.text;
}
