import type { ResultType } from '@/types/common/result';
import type { IMechCrewSeat } from '@/types/pilot/MechCrewSeats';
/**
 * Unit Serialization Types
 *
 * Defines JSON save/load formats and serialization interfaces.
 *
 * @spec openspec/specs/serialization-formats/spec.md
 */
import type { IUnitDefinitionReference } from '@/types/unit/UnitDefinition';

import { IBattleMech } from './BattleMechInterfaces';

/**
 * File format version for backwards compatibility
 */
export const CURRENT_FORMAT_VERSION = '1.0.0';

/**
 * Serialized unit envelope (wrapper for saved units).
 *
 * Generic over the inner `unit` payload so the same envelope shape can carry
 * either the typed `ISerializedUnit` (the in-app save/load path) or a loose
 * `Record<string, unknown>` (the import boundary, where the unit shape can
 * vary by source format and is validated at the service layer instead of the
 * file format layer). Defaults to the typed shape; the persistence module
 * re-exports a loose-shape alias for the import path.
 */
export interface ISerializedUnitEnvelope<T = ISerializedUnit> {
  readonly formatVersion: string;
  readonly savedAt: string;
  readonly application: string;
  readonly applicationVersion: string;
  readonly unit: T;
}

/**
 * Serialized unit data
 */
export interface ISerializedUnit {
  // Identity
  readonly id: string;
  readonly chassis: string;
  readonly model: string;
  readonly variant?: string;

  // Classification
  readonly unitType: string;
  readonly configuration: string;
  readonly techBase: string;
  readonly rulesLevel: string;
  readonly era: string;
  readonly year: number;
  /** Original construction year retained through redesigns (MTF original era). */
  readonly originalBuildYear?: number;
  readonly tonnage: number;
  readonly mulId?: number | string;
  /** Originating definition retained across draft and library round trips. */
  readonly sourceDefinition?: IUnitDefinitionReference;
  readonly role?: string;

  // Structural components
  readonly engine: ISerializedEngine;
  readonly gyro: ISerializedGyro;
  readonly cockpit: string;
  readonly structure: ISerializedStructure;

  // Armor
  readonly armor: ISerializedArmor;

  // Heat sinks
  readonly heatSinks: ISerializedHeatSinks;
  /**
   * BattleMech RISC Heat Sink Override Kit installed (MegaMek 48fcb2f64
   * MtfFile.java:152,277-282,313,1645-1648; Mek.java:233,5326-5330,6619-6625).
   * Present only when true; absence means no kit and is never defaulted to false.
   */
  readonly riscHeatSinkOverrideKit?: boolean;

  // Movement
  readonly movement: ISerializedMovement;

  // Equipment
  readonly equipment: ISerializedEquipment[];

  // Critical slots
  readonly criticalSlots: ISerializedCriticalSlots;

  // Optional
  readonly quirks?: string[];
  /** Native LOCATION:SLOT:WEAPON_NAME keys; legacy name keys remain readable. */
  readonly weaponQuirks?: Record<string, string[]>;
  readonly fluff?: ISerializedFluff;

  // OmniMech-specific
  readonly isOmni?: boolean;
  readonly baseChassisHeatSinks?: number;
  readonly clanName?: string;
  /** Mixed Tech per-component selections, keyed by TechBaseComponent. */
  readonly componentTechBases?: Readonly<
    Partial<Record<string, 'INNER_SPHERE' | 'CLAN'>>
  >;
  /** Authored Tripod/QuadVee crew seats; unassigned seats are absent. */
  readonly crewSeats?: readonly IMechCrewSeat[];
}

/**
 * Serialized engine data
 */
export interface ISerializedEngine {
  readonly type: string;
  readonly rating: number;
}

/**
 * Serialized gyro data
 */
export interface ISerializedGyro {
  readonly type: string;
}

/**
 * Serialized structure data
 */
export interface ISerializedStructure {
  readonly type: string;
  /** FrankenMek only: structure tonnage per location (MtfFile.java:669-691). */
  readonly locationTonnage?: Readonly<Record<string, number>>;
  /** Explicit FrankenMek donor types; omitted entries use native defaults.
   * Absence of the entire map preserves legacy, global-structure behavior. */
  readonly typeByLocation?: Readonly<Record<string, string>>;
}

/**
 * Serialized armor data
 */
export interface ISerializedArmor {
  readonly type: string;
  readonly allocation: Record<string, number | { front: number; rear: number }>;
  /**
   * Optional editor paid armor tonnage (finite nonnegative tons, no default)
   * for portable uniform BattleMech saves (MegaMek 48fcb2f64
   * TestEntity.java:584-586,1020; Entity.java:17131-17137). Distinct from
   * allocated points; absent when omitted and never valid on PATCHWORK armor.
   */
  readonly paidTonnage?: number;
  /** Patchwork mech only: each location's native armor type code. */
  readonly typeByLocation?: Readonly<Record<string, number>>;
  /**
   * Patchwork mech only: the tech base of each location's armor, parallel to
   * the contract's `typeByLocation` (which keeps only the integer type code).
   * MegaMek MtfFile.java:483-525 reads each line's type and tech separately.
   * Present only when `type` is PATCHWORK; keys are a subset of
   * `typeByLocation`'s; a location without an entry has unknown tech. Same wire
   * values as `componentTechBases`; never defaulted or derived from the unit.
   */
  readonly techBaseByLocation?: Readonly<
    Partial<Record<string, 'CLAN' | 'INNER_SPHERE'>>
  >;
}

/**
 * Serialized heat sinks data
 */
export interface ISerializedHeatSinks {
  readonly type: string;
  readonly count: number;
}

/**
 * Serialized movement data
 */
export interface ISerializedMovement {
  readonly walk: number;
  readonly jump: number;
  readonly jumpJetType?: string;
  readonly enhancements?: string[];
}

/**
 * Serialized equipment item
 */
export interface ISerializedEquipment {
  readonly id: string;
  /** Optional mounted category evidence; absence is not a non-ammo default. */
  readonly isAmmo?: boolean;
  readonly location: string;
  readonly slots?: number[];
  readonly isRearMounted?: boolean;
  readonly linkedAmmo?: string;
  readonly isRemovable?: boolean;
  readonly isOmniPodMounted?: boolean;
}

/** Definition readers accept immutable placements without copying schema facts. */
export type ISerializedEquipmentInput = Omit<ISerializedEquipment, 'slots'> & {
  readonly slots?: readonly number[];
};

/**
 * Serialized critical slots
 */
export interface ISerializedCriticalSlots {
  readonly [location: string]: (string | null)[];
}

/**
 * Fluff/flavor text
 */
export interface ISerializedFluff {
  readonly overview?: string;
  readonly capabilities?: string;
  readonly history?: string;
  readonly deployment?: string;
  readonly variants?: string;
  readonly notableUnits?: string;
  readonly manufacturer?: string;
  readonly primaryFactory?: string;
  readonly systemManufacturer?: Record<string, string>;
}

export interface ISerializationData {
  readonly serializedContent: string;
  readonly warnings: string[];
}

export interface ISerializationError {
  readonly errors: string[];
  readonly warnings: string[];
}

export type ISerializationResult = ResultType<
  ISerializationData,
  ISerializationError
>;

export interface IDeserializationData {
  readonly unit: IBattleMech;
  readonly warnings: string[];
  readonly migrations: string[];
}

export interface IDeserializationError {
  readonly errors: string[];
  readonly warnings: string[];
  readonly migrations: string[];
}

export type IDeserializationResult = ResultType<
  IDeserializationData,
  IDeserializationError
>;

/**
 * Unit serializer interface
 */
export interface IUnitSerializer {
  serialize(unit: IBattleMech): ISerializationResult;
  deserialize(data: string): IDeserializationResult;
  validateFormat(data: string): { isValid: boolean; errors: string[] };
  getFormatVersion(data: string): string | null;
}

/**
 * MTF (MegaMekLab Text Format) specific types
 */
export interface IMTFData {
  readonly version: string;
  readonly chassis: string;
  readonly model: string;
  readonly config: string;
  readonly techBase: string;
  readonly era: string;
  readonly source: string;
  readonly rules: string;
  readonly mass: number;
  readonly engine: string;
  readonly structure: string;
  readonly myomer: string;
  readonly heatSinks: string;
  readonly walkMP: number;
  readonly jumpMP: number;
  readonly armor: string;
  readonly armorValues: Record<string, number>;
  readonly weapons: string[];
  readonly criticals: Record<string, string[]>;
  readonly fluff?: Record<string, string>;
}

/**
 * MTF exporter interface
 */
export interface IMTFExporter {
  export(unit: IBattleMech): ISerializationResult;
}
