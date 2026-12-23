import { SHEET_TONE } from './RecordSheetPanels.styles';

export const LOCATION_NAMES: Record<string, string> = {
  head: 'Head',
  center_torso: 'Center Torso',
  left_torso: 'Left Torso',
  right_torso: 'Right Torso',
  left_arm: 'Left Arm',
  right_arm: 'Right Arm',
  left_leg: 'Left Leg',
  right_leg: 'Right Leg',
};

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
