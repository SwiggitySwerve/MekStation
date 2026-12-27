/**
 * Pilot Repository — shared types
 *
 * A leaf module, so PilotRepository and its career helpers share these
 * without a circular import.
 */

export enum PilotErrorCode {
  NotFound = 'NOT_FOUND',
  ValidationError = 'VALIDATION_ERROR',
  DatabaseError = 'DATABASE_ERROR',
  InsufficientXp = 'INSUFFICIENT_XP',
}

export interface IPilotOperationResult {
  readonly success: boolean;
  readonly id?: string;
  readonly error?: string;
  readonly errorCode?: PilotErrorCode;
}

export function pilotNotFound(pilotId: string): IPilotOperationResult {
  return {
    success: false,
    error: `Pilot ${pilotId} not found`,
    errorCode: PilotErrorCode.NotFound,
  };
}
