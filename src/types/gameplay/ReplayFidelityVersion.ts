/**
 * Immutable producer-rules metadata, independent of schema/projector versions.
 * This preparation accepts version 2 without activating a version-2 producer.
 * Absent/1 retains historical semantics; exactness requires separate evidence.
 * Published numbers never acquire new rules. C-1c 2b introduces its rule at 3.
 * @spec openspec/changes/prepare-replay-fidelity-readers/specs/game-state-management/spec.md
 */
import { GameEventType } from './GameSessionCoreTypes';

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

/** Check every GameCreated in a log; a log with none reads as version 1. */
export function readLogReplayFidelityVersion(
  events: readonly unknown[],
  readerMaximum = REPLAY_FIDELITY_READER_MAX_VERSION,
): number {
  let version: number | undefined;
  for (const event of events) {
    if (
      typeof event === 'object' &&
      event !== null &&
      Reflect.get(event, 'type') === GameEventType.GameCreated
    ) {
      const read = readReplayFidelityVersion(
        Reflect.get(event, 'payload'),
        readerMaximum,
      );
      version ??= read;
    }
  }
  return version ?? LEGACY_REPLAY_FIDELITY_VERSION;
}

/**
 * HTTP twin of `SessionJoin.replayFidelityReaderMaxVersion`: a stored-log
 * GET names the highest version its build can fold. Old pages send none.
 */
export const REPLAY_FIDELITY_READER_MAX_PARAM = 'replayFidelityReaderMax';
export const REPLAY_FIDELITY_READER_MAX_QUERY = `${REPLAY_FIDELITY_READER_MAX_PARAM}=${REPLAY_FIDELITY_READER_MAX_VERSION}`;

/** Absent or invalid means 1, as for an absent SessionJoin capability. */
export function parseReplayFidelityReaderMax(value: unknown): number {
  const parsed =
    typeof value === 'string' && /^[1-9][0-9]*$/.test(value)
      ? Number(value)
      : Number.NaN;
  return Number.isSafeInteger(parsed) ? parsed : LEGACY_REPLAY_FIDELITY_VERSION;
}

/**
 * True only when the log is stamped above the requester's maximum. A
 * malformed stamp is not this gate's refusal: the route serves it as it
 * always has, and the requester's own reader refuses it.
 */
export function isReplayLogAboveReaderMax(
  log: unknown,
  readerMaximum: number,
): boolean {
  if (!Array.isArray(log)) return false;
  try {
    readLogReplayFidelityVersion(log, readerMaximum);
    return false;
  } catch (error) {
    if (!(error instanceof ReplayFidelityVersionError)) throw error;
    return error.code === 'reload-required';
  }
}

export function isReplayFidelityReloadRequired(error: {
  readonly reason?: string;
}): boolean {
  return error.reason?.startsWith('reload-required:') === true;
}
