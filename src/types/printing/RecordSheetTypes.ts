/**
 * Record Sheet Types
 *
 * Interfaces for PDF record sheet generation and preview rendering.
 *
 * @spec openspec/specs/record-sheet-export/spec.md
 */

import type { MechCrewRole, MechCrewType } from '../pilot/MechCrewType';

import { MechLocation } from '../construction/CriticalSlotAllocation';
import { LOCATION_ABBREVIATION_MAP } from '../construction/MechConfigurationSystem';
export type {
  RecordSheetVehicleMotionType,
  RecordSheetVehicleTurretConfig,
} from './RecordSheetVehicleTypes';

/**
 * Paper size options for PDF generation
 */
export enum PaperSize {
  LETTER = 'letter',
  A4 = 'a4',
}

/**
 * Paper dimensions in points (1/72 inch)
 */
export const PAPER_DIMENSIONS: Record<
  PaperSize,
  { width: number; height: number }
> = {
  [PaperSize.LETTER]: { width: 612, height: 792 }, // 8.5" x 11"
  [PaperSize.A4]: { width: 595, height: 842 }, // 210mm x 297mm
};

/**
 * DPI multiplier for PDF export (4x = 288 DPI).
 * Bounded to keep Letter at 2448×3168 and A4 at 2380×3368.
 * 20x produced a 12240×15840 canvas (~775MB RGBA) and is not permitted.
 */
export const PDF_DPI_MULTIPLIER = 4;

/**
 * DPI multiplier for in-app preview rendering (4x = 288 DPI).
 * Matches PDF rasterization so zoom up to 300% stays sharp without a 20x buffer.
 */
export const PREVIEW_DPI_MULTIPLIER = 4;

/**
 * Record sheet header data
 */
export interface IRecordSheetHeader {
  readonly unitName: string;
  readonly chassis: string;
  readonly model: string;
  readonly tonnage: number;
  readonly techBase: string;
  readonly rulesLevel: string;
  readonly era: string;
  readonly role?: string;
  readonly engineDescription?: string;
  /** Absent means unknown (failed or missing); never substitute 0 for unknown. */
  readonly battleValue?: number;
  /** C-bills. Absent means not calculated; never substitute 0 for unknown. */
  readonly cost?: number;
}

/**
 * Movement data for record sheet
 */
export interface IRecordSheetMovement {
  readonly walkMP: number;
  readonly runMP: number;
  readonly jumpMP: number;
  readonly jumpJetType?: string;
  readonly hasMASC: boolean;
  readonly hasTSM: boolean;
  readonly hasSupercharger: boolean;
}

/**
 * Armor data for a single location
 */
export interface ILocationArmor {
  readonly location: string;
  readonly abbreviation: string;
  readonly current: number;
  readonly maximum: number;
  readonly rear?: number;
  readonly rearMaximum?: number;
}

/**
 * Complete armor data for record sheet
 */
export interface IRecordSheetArmor {
  readonly type: string;
  readonly totalPoints: number;
  readonly locations: readonly ILocationArmor[];
}

/**
 * Internal structure data for a single location
 */
export interface ILocationStructure {
  readonly location: string;
  readonly abbreviation: string;
  readonly points: number;
}

/**
 * Complete structure data for record sheet
 */
export interface IRecordSheetStructure {
  readonly type: string;
  readonly totalPoints: number;
  readonly locations: readonly ILocationStructure[];
}

/**
 * Equipment entry for the weapons/equipment table
 */
export interface IRecordSheetEquipment {
  readonly id: string;
  readonly name: string;
  readonly location: string;
  readonly locationAbbr: string;
  readonly heat: number | string;
  readonly damage: number | string;
  /** Damage type code: [DE]=Direct Energy, [DB]=Direct Ballistic, [M]=Missile, [E]=Equipment */
  readonly damageCode?: string;
  readonly minimum: number | string;
  readonly short: number | string;
  readonly medium: number | string;
  readonly long: number | string;
  readonly quantity: number;
  readonly isWeapon: boolean;
  readonly isAmmo: boolean;
  readonly isEquipment?: boolean;
  readonly ammoCount?: number;
}

/**
 * Heat sink data for record sheet
 */
export interface IRecordSheetHeatSinks {
  readonly type: string;
  readonly count: number;
  readonly capacity: number;
  readonly integrated: number;
  readonly external: number;
}

/**
 * Critical slot entry
 */
export interface IRecordSheetCriticalSlot {
  readonly slotNumber: number;
  readonly content: string;
  readonly isSystem: boolean;
  readonly isHittable: boolean;
  readonly isRollAgain: boolean;
  readonly equipmentId?: string;
}

/**
 * Critical slots for a location
 */
export interface ILocationCriticals {
  readonly location: string;
  readonly abbreviation: string;
  readonly slots: readonly IRecordSheetCriticalSlot[];
}

/**
 * Pilot/warrior data
 */
export interface IRecordSheetPilot {
  readonly name: string;
  readonly gunnery: number;
  readonly piloting: number;
  readonly wounds: number;
  /** Aerospace pilots may track Edge separately from wounds. */
  readonly edge?: number;
}

/** Complete native roster; an absent pilot leaves that slot unassigned. */
export interface IRecordSheetMechCrew {
  readonly crewType: MechCrewType;
  readonly slots: readonly {
    readonly slotIndex: number;
    readonly role: MechCrewRole;
    readonly pilot?: Omit<IRecordSheetPilot, 'edge'>;
  }[];
}

/**
 * Printable Special Abilities entry — Phase 5 Wave 3.
 * Mirrors `ISPASectionEntry` from the recordsheet helper but is duplicated
 * here so the print-types layer doesn't depend on `@/lib/spa`.
 */
export interface IRecordSheetSPAEntry {
  readonly abilityId: string;
  readonly displayName: string;
  readonly category: string;
  readonly headline: string;
  readonly truncatedDescription: string;
  readonly xpSpent?: number;
}

// =============================================================================
// Discriminated union — per-type record sheet data
// =============================================================================

/**
 * Mech sub-type string used for template selection.
 */
export type MechSubType = 'biped' | 'quad' | 'tripod' | 'lam' | 'quadvee';

export type RecordSheetUnitType =
  | 'mech'
  | 'vehicle'
  | 'aerospace'
  | 'battlearmor'
  | 'infantry'
  | 'protomech';

/**
 * Mech record sheet data (existing shape, preserved for regression safety).
 *
 * `unitType: 'mech'` is the discriminant used by the renderer dispatcher.
 */
export interface IMechRecordSheetData {
  readonly unitType: 'mech';
  readonly header: IRecordSheetHeader;
  readonly movement: IRecordSheetMovement;
  readonly armor: IRecordSheetArmor;
  readonly structure: IRecordSheetStructure;
  readonly equipment: readonly IRecordSheetEquipment[];
  readonly heatSinks: IRecordSheetHeatSinks;
  readonly criticals: readonly ILocationCriticals[];
  readonly pilot?: IRecordSheetPilot;
  readonly crew?: IRecordSheetMechCrew;
  /** Phase 5 Wave 3 — printable Special Abilities block. */
  readonly specialAbilities?: readonly IRecordSheetSPAEntry[];
  readonly mechType: MechSubType;
}

export * from './RecordSheetSchemas';

/**
 * Error thrown when `RecordSheetService.extractData` receives an unsupported unit type.
 */
export class UnsupportedUnitTypeError extends Error {
  constructor(readonly unitType: string) {
    super(`Unsupported unit type for record sheet extraction: '${unitType}'`);
    this.name = 'UnsupportedUnitTypeError';
  }
}

/**
 * Render context for drawing record sheet elements
 */
export interface IRenderContext {
  readonly canvas: HTMLCanvasElement;
  readonly ctx: CanvasRenderingContext2D;
  readonly width: number;
  readonly height: number;
  readonly scale: number;
  readonly paperSize: PaperSize;
}

/**
 * Positioning rectangle
 */
export interface IRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/**
 * All mech locations for abbreviation mapping
 * Includes biped, quad, tripod, and aerospace locations
 */
const ALL_MECH_LOCATIONS: MechLocation[] = [
  MechLocation.HEAD,
  MechLocation.CENTER_TORSO,
  MechLocation.LEFT_TORSO,
  MechLocation.RIGHT_TORSO,
  MechLocation.LEFT_ARM,
  MechLocation.RIGHT_ARM,
  MechLocation.LEFT_LEG,
  MechLocation.RIGHT_LEG,
  MechLocation.CENTER_LEG, // Tripod
  MechLocation.FRONT_LEFT_LEG, // Quad
  MechLocation.FRONT_RIGHT_LEG, // Quad
  MechLocation.REAR_LEFT_LEG, // Quad
  MechLocation.REAR_RIGHT_LEG, // Quad
  MechLocation.NOSE, // LAM/Aerospace
  MechLocation.LEFT_WING, // LAM/Aerospace
  MechLocation.RIGHT_WING, // LAM/Aerospace
  MechLocation.AFT, // LAM/Aerospace
  MechLocation.FUSELAGE, // LAM/Aerospace
];

/**
 * Location abbreviation mapping (all mech types for record sheets)
 *
 * @see LOCATION_ABBREVIATION_MAP in MechConfigurationSystem for full mapping
 */
export const LOCATION_ABBREVIATIONS: Record<string, string> =
  Object.fromEntries(
    ALL_MECH_LOCATIONS.map((loc) => [loc, LOCATION_ABBREVIATION_MAP[loc]]),
  );

/**
 * Location display names (all mech types for record sheets)
 *
 * Note: MechLocation enum values are already display names (e.g., 'Left Arm')
 */
export const LOCATION_NAMES: Record<string, string> = Object.fromEntries(
  ALL_MECH_LOCATIONS.map((loc) => [loc, loc]),
);

/**
 * Options for PDF export
 */
export interface IPDFExportOptions {
  readonly paperSize: PaperSize;
  readonly includePilotData: boolean;
  readonly filename?: string;
}

/**
 * Options for preview rendering
 */
export interface IPreviewOptions {
  readonly showGrid: boolean;
  readonly highlightEmpty: boolean;
  readonly scale: number;
}
