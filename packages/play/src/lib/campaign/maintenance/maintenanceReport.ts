/**
 * The day report's line for one maintenance check under `logMaintenance`
 * (MekHQ Maintenance.java:241-275).
 */
import type { PartQuality } from '@/types/campaign/quality/PartQuality';

import { getQualityLetter } from '@/types/campaign/quality/PartQuality';

import type { IMaintenanceModifier } from './maintenanceCheck';

export interface IMaintenanceLine {
  readonly unitName: string;
  readonly roll: number;
  readonly targetNumber: number;
  readonly modifiers: readonly IMaintenanceModifier[];
  /** Quirk modifiers, each already written as name and signed value. */
  readonly quirks: readonly string[];
  readonly before: PartQuality;
  readonly after: PartQuality;
  readonly maintained: boolean;
  /** What the check broke, in words; absent when it broke nothing. */
  readonly damage?: string;
  readonly reversed?: boolean;
}

const signed = (value: number): string =>
  value < 0 ? `${value}` : `+${value}`;

/** Name, roll, number needed, its parts, pass or fail and the quality. */
export function maintenanceLine(line: IMaintenanceLine): string {
  const { before, after, reversed } = line;
  const letter = (quality: PartQuality) => getQualityLetter(quality, reversed);
  const parts = [
    ...line.modifiers.map(
      ({ name, modifier }) => `${name} ${signed(modifier)}`,
    ),
    ...line.quirks,
  ].join(', ');
  const quality =
    before === after
      ? `stays ${letter(after)}`
      : `${after < before ? 'fell' : 'rose'} from ${letter(before)} to ${letter(after)}`;
  return [
    `Maintenance check of ${line.unitName}: rolled ${line.roll}, needed ${line.targetNumber} (${parts}).`,
    `${line.roll < line.targetNumber ? 'Failed' : 'Passed'}; quality ${quality}.`,
    line.maintained ? undefined : 'No technician had time to maintain it.',
    line.damage && `The check damaged it: ${line.damage}.`,
  ]
    .filter(Boolean)
    .join(' ');
}
