import { DEFAULT_UNIT_QUALITY, type PartQuality } from './PartQuality';

/** Points of armor or structure a bad check cost one location. */
export interface IMaintenanceDamage {
  readonly kind: 'armor' | 'structure';
  readonly location: string;
  readonly points: number;
}

/** The last maintenance check of a unit. */
export interface IMaintenanceRecord {
  /** Campaign day of the check, as an ISO date. */
  readonly date: string;
  /** False when no technician had time for the unit. */
  readonly maintained: boolean;
  /** Hours taken from the repair shift; a hired technician takes none. */
  readonly shiftHours: number;
  readonly roll: number;
  readonly targetNumber: number;
  readonly qualityBefore: PartQuality;
  /** What a very bad check broke. */
  readonly damage?: IMaintenanceDamage;
  /** The quirk modifiers in the target number, as the player reads them. */
  readonly quirks?: readonly string[];
}

/** How well a unit has been kept. A unit without one has standard quality. */
export interface IUnitMaintenance {
  readonly quality: PartQuality;
  /** Days counted toward the next check; quiet days count for a quarter. */
  readonly cycleDays: number;
  /** The last day counted, so a repeated day counts once. */
  readonly countedOn?: string;
  readonly lastCheck?: IMaintenanceRecord;
  /** Days between checks, only where a quirk lengthens the cycle. */
  readonly cycleLength?: number;
}

/** How a unit is kept before its first day of maintenance. */
export const NEW_UNIT_MAINTENANCE: IUnitMaintenance = {
  quality: DEFAULT_UNIT_QUALITY,
  cycleDays: 0,
};
