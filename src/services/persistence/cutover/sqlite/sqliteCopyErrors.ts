/**
 * Typed refusals for the offline SQLite copy boundary.
 * @spec openspec/specs/campaign-persistence/spec.md
 */

export enum SqliteCopyErrorCode {
  InvalidOptions = 'InvalidOptions',
  RefusedPath = 'RefusedPath',
  SourceMissing = 'SourceMissing',
  SourceChangedDuringCopy = 'SourceChangedDuringCopy',
  IntegrityFailed = 'IntegrityFailed',
  ExistingRunInvalid = 'ExistingRunInvalid',
  RunInvalid = 'RunInvalid',
  TargetNotEmpty = 'TargetNotEmpty',
  RestoreMismatch = 'RestoreMismatch',
}

export class SqliteCopyError extends Error {
  constructor(
    readonly code: SqliteCopyErrorCode,
    message: string,
    readonly details: readonly string[] = [],
  ) {
    super(
      details.length > 0 ? `${message}\n- ${details.join('\n- ')}` : message,
    );
    this.name = 'SqliteCopyError';
  }
}
