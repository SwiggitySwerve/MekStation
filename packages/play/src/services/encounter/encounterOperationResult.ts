/** What an encounter write answers, on the server and over the API. */

export enum EncounterErrorCode {
  NotFound = 'NOT_FOUND',
  DuplicateName = 'DUPLICATE_NAME',
  ValidationError = 'VALIDATION_ERROR',
  DatabaseError = 'DATABASE_ERROR',
  InvalidStatus = 'INVALID_STATUS',
}

export interface IEncounterOperationResult {
  readonly success: boolean;
  readonly id?: string;
  readonly error?: string;
  readonly errorCode?: EncounterErrorCode;
}
