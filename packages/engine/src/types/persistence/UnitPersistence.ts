/**
 * Unit Persistence Types
 *
 * Types for custom unit storage and version history.
 */

import type { ResultType } from '@/types/common/result';
import type { ISerializedUnitEnvelope as ISerializedUnitEnvelopeGeneric } from '@/types/unit/UnitSerialization';

import type { RulesLevel } from '../enums/RulesLevel';
import type { TechBase } from '../enums/TechBase';
import type { WeightClass } from '../enums/WeightClass';
import type { Era } from '../temporal/Era';

/**
 * Custom unit record as stored in database
 */
export interface ICustomUnitRecord {
  readonly id: string;
  readonly chassis: string;
  readonly variant: string;
  readonly tonnage: number;
  readonly techBase: TechBase;
  readonly era: Era;
  readonly rulesLevel: RulesLevel;
  readonly unitType: string;
  readonly data: string; // JSON string of ISerializedUnit
  readonly currentVersion: number;
  readonly createdAt: string;
  readonly updatedAt: string;
}

/**
 * Custom unit index entry (lightweight for listing)
 */
export interface ICustomUnitIndexEntry {
  readonly id: string;
  readonly chassis: string;
  readonly variant: string;
  readonly tonnage: number;
  readonly techBase: TechBase;
  /** Present when the design mixes both technologies. */
  readonly isMixedTech?: true;
  readonly era: Era;
  /** The year the design is first built; absent when it names none. */
  readonly year?: number;
  readonly rulesLevel: RulesLevel;
  readonly unitType: string;
  readonly weightClass: WeightClass;
  readonly currentVersion: number;
  readonly createdAt: string;
  readonly updatedAt: string;
}

/**
 * Version history entry
 */
export interface IVersionEntry {
  readonly id: string;
  readonly unitId: string;
  readonly version: number;
  readonly savedAt: string;
  readonly notes: string | null;
  readonly revertSource: number | null;
}

/**
 * Full version record with data
 */
export interface IVersionRecord extends IVersionEntry {
  readonly data: string; // JSON string of ISerializedUnit
}

/**
 * Version metadata for listing
 */
export interface IVersionMetadata {
  readonly version: number;
  readonly savedAt: string;
  readonly notes: string | null;
  readonly revertSource: number | null;
}

/**
 * Create unit request
 *
 * Note: `data` is intentionally typed as Record<string, unknown> because:
 * - It represents a serialized unit from various sources (JSON import, MTF conversion, etc.)
 * - The actual structure varies by unit type (BattleMech, Vehicle, Aerospace, etc.)
 * - Runtime validation is performed before persisting to database
 * - Strict typing would require complex discriminated unions that don't provide value here
 */
export interface ICreateUnitRequest {
  readonly chassis: string;
  readonly variant: string;
  /** Serialized unit data (ISerializedUnit) - validated at runtime */
  readonly data: Record<string, unknown>;
  readonly notes?: string;
}

/**
 * Update unit request
 *
 * Note: `data` is intentionally typed as Record<string, unknown> because:
 * - It represents a serialized unit from various sources
 * - The actual structure varies by unit type
 * - Runtime validation is performed before persisting
 */
export interface IUpdateUnitRequest {
  /** Serialized unit data (ISerializedUnit) - validated at runtime */
  readonly data: Record<string, unknown>;
  readonly notes?: string;
  /**
   * Compare-and-swap token: the version the writer last read or saved. When
   * present and not equal to the stored version, the update is refused with
   * `VERSION_CONFLICT` and nothing is written. Absent keeps last-writer-wins.
   */
  readonly baseVersion?: number;
}

/**
 * Success data for unit operations (create, update, delete, revert)
 */
export interface IUnitOperationData {
  readonly id: string;
  readonly version?: number;
}

/**
 * Error data for unit operations
 */
export interface IUnitOperationError {
  readonly message: string;
  readonly errorCode?: UnitErrorCode;
  /** The stored version, set on `VERSION_CONFLICT`. */
  readonly currentVersion?: number;
}

/**
 * Unit operation result - discriminated union via ResultType
 */
export type IUnitOperationResult = ResultType<
  IUnitOperationData,
  IUnitOperationError
>;

/**
 * Error codes for unit operations
 */
export enum UnitErrorCode {
  DUPLICATE_NAME = 'DUPLICATE_NAME',
  NOT_FOUND = 'NOT_FOUND',
  VERSION_NOT_FOUND = 'VERSION_NOT_FOUND',
  VALIDATION_ERROR = 'VALIDATION_ERROR',
  DATABASE_ERROR = 'DATABASE_ERROR',
  CANONICAL_PROTECTED = 'CANONICAL_PROTECTED',
  READ_ONLY = 'READ_ONLY',
  VERSION_CONFLICT = 'VERSION_CONFLICT',
}

/**
 * Clone name suggestion
 */
export interface ICloneNameSuggestion {
  readonly chassis: string;
  readonly variant: string;
  readonly suggestedVariant: string;
}

/**
 * Serialized unit envelope for export/import.
 *
 * Specialised alias of the generic `ISerializedUnitEnvelope` from
 * `@/types/unit/UnitSerialization` (the single source-of-truth definition,
 * PR6 collapse). The persistence layer pins the inner `unit` payload to a
 * loose `Record<string, unknown>` because:
 * - Import files come from external sources (user uploads, other apps, etc.)
 * - Format must remain flexible for backward/forward compatibility
 * - Strict validation happens during the import process
 * - Type safety is enforced at the service layer, not the file format layer
 *
 * Persistence keeps a dedicated alias because `src/types/index.ts`
 * namespaces the persistence barrel (`export * as persistence`) to avoid
 * collision with the typed `unit` re-exports at the top-level barrel.
 */
export type ISerializedUnitEnvelope = ISerializedUnitEnvelopeGeneric<
  Record<string, unknown>
>;

export interface IImportData {
  readonly unitId: string;
  readonly warnings?: readonly string[];
  /** Construction diagnostics saved with the definition; the unit still imports. */
  readonly constructionWarnings?: readonly string[];
}

export interface IImportError {
  readonly message: string;
  readonly warnings?: readonly string[];
  readonly suggestedName?: string;
  readonly validationErrors?: readonly string[];
}

/**
 * Import result - discriminated union via ResultType
 */
export type IImportResult = ResultType<IImportData, IImportError>;
