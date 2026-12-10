/**
 * Immutable producer-rules metadata, independent of schema/projector versions.
 * This preparation accepts version 2 without activating a version-2 producer.
 * Absent/1 retains historical semantics; exactness requires separate evidence.
 * Published numbers never acquire new rules. C-1c 2b introduces its rule at 3.
 * @spec openspec/changes/prepare-replay-fidelity-readers/specs/game-state-management/spec.md
 */
export const LEGACY_REPLAY_FIDELITY_VERSION = 1;
export const REPLAY_FIDELITY_READER_MAX_VERSION = 2;
export type ReplayFidelityVersion = 1 | 2;

export const REPLAY_FIDELITY_RELOAD_REASON =
  'reload-required: Reload this tab to open this match.';

export class ReplayFidelityVersionError extends Error {
  readonly name = 'ReplayFidelityVersionError';

  constructor(readonly code: 'invalid-fidelity-version' | 'reload-required') {
    super(
      code === 'reload-required'
        ? REPLAY_FIDELITY_RELOAD_REASON
        : 'Invalid replay producer-rules version',
    );
  }
}

export function validateReplayFidelityVersion(
  value: unknown,
  readerMaximum = REPLAY_FIDELITY_READER_MAX_VERSION,
): number {
  if (
    typeof value !== 'number' ||
    !Number.isSafeInteger(value) ||
    value < LEGACY_REPLAY_FIDELITY_VERSION
  )
    throw new ReplayFidelityVersionError('invalid-fidelity-version');
  if (
    !Number.isSafeInteger(readerMaximum) ||
    readerMaximum < LEGACY_REPLAY_FIDELITY_VERSION
  )
    throw new ReplayFidelityVersionError('invalid-fidelity-version');
  if (value > readerMaximum)
    throw new ReplayFidelityVersionError('reload-required');
  return value;
}

/** Read only: never backfill, mutate, upcast or admit an unvalidated source. */
export function readReplayFidelityVersion(
  payload: unknown,
  readerMaximum = REPLAY_FIDELITY_READER_MAX_VERSION,
): number {
  if (payload === null || typeof payload !== 'object' || Array.isArray(payload))
    throw new ReplayFidelityVersionError('invalid-fidelity-version');
  const value = Object.hasOwn(payload, 'replayFidelityVersion')
    ? Reflect.get(payload, 'replayFidelityVersion')
    : LEGACY_REPLAY_FIDELITY_VERSION;
  return validateReplayFidelityVersion(value, readerMaximum);
}

export function isReplayFidelityReloadRequired(error: {
  readonly reason?: string;
}): boolean {
  return error.reason?.startsWith('reload-required:') === true;
}
