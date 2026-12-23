/**
 * Pure validation and refusal builders for custom unit compare-and-swap updates.
 *
 * @spec openspec/specs/unit-services/spec.md
 */
import {
  type IUnitOperationResult,
  UnitErrorCode,
} from '@/types/persistence/UnitPersistence';

/** Validate an optional `baseVersion` token before reading or writing SQLite. */
export function validateCustomUnitBaseVersion(
  baseVersion: unknown,
): IUnitOperationResult | null {
  if (baseVersion === undefined) return null;
  if (
    typeof baseVersion === 'number' &&
    Number.isSafeInteger(baseVersion) &&
    baseVersion >= 1
  ) {
    return null;
  }
  return {
    success: false,
    error: {
      message: 'baseVersion must be a positive integer when present',
      errorCode: UnitErrorCode.VALIDATION_ERROR,
    },
  };
}

/** Refusal for an update whose base version is not the stored version. */
export function customUnitVersionConflict(
  id: string,
  baseVersion: number,
  currentVersion: number,
): IUnitOperationResult {
  return {
    success: false,
    error: {
      message: `Unit "${id}" is at version ${currentVersion}, not version ${baseVersion}; nothing was written.`,
      errorCode: UnitErrorCode.VERSION_CONFLICT,
      currentVersion,
    },
  };
}

/** Refusal when a targeted custom unit row does not exist. */
export function customUnitNotFound(id: string): IUnitOperationResult {
  return {
    success: false,
    error: {
      message: `Unit "${id}" not found`,
      errorCode: UnitErrorCode.NOT_FOUND,
    },
  };
}
