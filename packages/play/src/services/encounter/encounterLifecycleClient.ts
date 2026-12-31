import type { IGameSession } from '@/types/gameplay';

import { brokenRequest } from '@/utils/loadJson';

import { encounterPath } from './encounterApiPath';
import {
  EncounterSessionRefused,
  type IEncounterSessionLinkOptions,
} from './EncounterLifecycle';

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

/** The words for an answer without a reason, as a proxy's page has none. */
function unexplained(method: 'POST' | 'PATCH', status: number): string {
  return status === 413
    ? `${FAILED[method]}, because its record is too large.`
    : brokenRequest(FAILED[method]);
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
    const message =
      result &&
      typeof result === 'object' &&
      'error' in result &&
      typeof result.error === 'string'
        ? result.error
        : unexplained(method, response.status);
    // Only an answer that can be read is a refusal. After any other the battle
    // may have been stored, so the caller may not give it up.
    if (
      result !== null &&
      method === 'POST' &&
      response.status >= 400 &&
      response.status < 500 &&
      response.status !== 408 &&
      response.status !== 429
    )
      throw new EncounterSessionRefused(message);
    throw new Error(message);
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
