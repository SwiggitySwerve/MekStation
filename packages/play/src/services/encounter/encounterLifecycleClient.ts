import type { IGameSession } from '@/types/gameplay';

import { NoAnswerError } from '@/utils/loadJson';

import { encounterPath } from './encounterApiPath';
import {
  EncounterSessionRefused,
  type IEncounterSessionLinkOptions,
} from './EncounterLifecycle';
import { EncounterErrorCode } from './encounterOperationResult';

// Shared encounter transport limit: launch and completion carry event histories.
const ENCOUNTER_SESSION_MIB = 16;
export const ENCOUNTER_SESSION_BODY_LIMIT = `${ENCOUNTER_SESSION_MIB}mb`;
export const ENCOUNTER_SESSION_MAX_BYTES = ENCOUNTER_SESSION_MIB * 1024 * 1024;

type FetchImpl = typeof fetch;

/** What failed, for an answer that does not say so itself. */
const FAILED = {
  POST: 'The battle could not be saved',
  PATCH: 'The result of the battle could not be saved',
};

/** The error for an answer without a reason, as a proxy's page has none. */
function unexplained(method: 'POST' | 'PATCH', status: number): Error {
  return status === 413
    ? new Error(`${FAILED[method]}, because its record is too large.`)
    : new NoAnswerError(FAILED[method]);
}

/** Transport only (browser fetch, or an injected in-process router). The server owns transition/evidence validation. */
async function writeEncounterSession(
  session: IGameSession,
  method: 'POST' | 'PATCH',
  options: IEncounterSessionLinkOptions = {},
  fetchImpl: FetchImpl = fetch,
): Promise<void> {
  const encounterId = session.config.encounterId;
  if (!encounterId) return;
  const response = await fetchImpl(`${encounterPath(encounterId)}/session`, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      gameId: session.id,
      events: session.events,
      ...(options.restart ? { restart: true } : {}),
    }),
  });
  const result: unknown = await response.json().catch(() => null);
  if (
    !response.ok ||
    !result ||
    typeof result !== 'object' ||
    !('success' in result) ||
    result.success !== true
  ) {
    const said =
      result &&
      typeof result === 'object' &&
      'error' in result &&
      typeof result.error === 'string'
        ? result.error
        : undefined;
    const failure =
      said === undefined
        ? unexplained(method, response.status)
        : new Error(said);
    // A 413 can come from the body limit before the route sees a start.
    // Keep the battle for retry after other unreadable answers.
    if (
      (result !== null || response.status === 413) &&
      method === 'POST' &&
      response.status >= 400 &&
      response.status < 500 &&
      response.status !== 408 &&
      response.status !== 429
    )
      throw new EncounterSessionRefused(
        failure.message,
        result !== null &&
          typeof result === 'object' &&
          'errorCode' in result &&
          result.errorCode === EncounterErrorCode.NotFound,
      );
    throw failure;
  }
}

export function linkEncounterSession(
  session: IGameSession,
  options: IEncounterSessionLinkOptions = {},
  fetchImpl?: FetchImpl,
): Promise<void> {
  return writeEncounterSession(session, 'POST', options, fetchImpl);
}

export function completeEncounterSession(
  session: IGameSession,
  fetchImpl?: FetchImpl,
): Promise<void> {
  return writeEncounterSession(session, 'PATCH', {}, fetchImpl);
}
