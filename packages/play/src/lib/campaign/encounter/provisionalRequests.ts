import { NoAnswerError, untilAnswered } from '@/utils/loadJson';
import { logger } from '@/utils/logger';
import { isValidUUID } from '@/utils/uuid';

/** The first create names this launch or generated opponent. */
export interface IProvisionalAttempt {
  attemptId?: string;
  refusedFirst?: boolean;
}

export function apiJsonHeaders(): HeadersInit {
  return { 'Content-Type': 'application/json' };
}

/** How often the server is asked to take back what a failed launch stored: about two minutes. */
const DISCARD_TRIES = 60;
/** A question that hangs this long is asked again. */
const DISCARD_ANSWER_MS = 10_000;
/** The player reads why the launch failed after this long at the latest. */
const DISCARD_WAIT_MS = 1000;

// One key per failure lets independent windows add and acknowledge their own
// work without rewriting a shared list. No campaign, roster or credentials.
const PREFIX = 'mekstation:failed-launch:v1:';
const active = new Set<string>();

function setPending(attemptId: string, pending: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    if (pending) window.localStorage.setItem(PREFIX + attemptId, '1');
    else window.localStorage.removeItem(PREFIX + attemptId);
  } catch {
    // Storage may be disabled or full. The live page still asks the server.
    logger.warn(
      'Could not update the pending launch cleanup in browser storage',
    );
  }
}

/**
 * A departing page can disappear before the first failed request answers.
 * Only a terminal departure abandons the attempt. The back/forward cache
 * can resume it, and another window must never cancel a live attempt.
 */
export function beginProvisionalAttempt(): {
  created: IProvisionalAttempt;
  stopWatching: () => void;
} {
  const created: IProvisionalAttempt = {};
  const stopWatching = () => {
    if (typeof window !== 'undefined')
      window.removeEventListener('pagehide', leave);
  };
  function leave(event: PageTransitionEvent): void {
    if (event.persisted) return;
    stopWatching();
    if (created.attemptId && !created.refusedFirst)
      setPending(created.attemptId, true);
  }
  if (typeof window !== 'undefined') window.addEventListener('pagehide', leave);
  return { created, stopWatching };
}

/** Record a known failure before the first await. */
export function discardCreated(
  { attemptId, refusedFirst }: IProvisionalAttempt,
  fetchImpl: typeof fetch,
): Promise<void> {
  if (!attemptId) return Promise.resolve();
  if (!refusedFirst) setPending(attemptId, true);
  return discard(attemptId, fetchImpl);
}

/** Retry withdrawals, never the launch or the generated opponent itself. */
export function resumeLaunchCleanup(): void {
  try {
    const storage = window.localStorage;
    for (const key of Object.keys(storage)) {
      if (!key.startsWith(PREFIX)) continue;
      const attemptId = key.slice(PREFIX.length);
      if (isValidUUID(attemptId) && storage.getItem(key) === '1')
        void discard(attemptId, fetch);
    }
  } catch {
    logger.warn('Could not read pending launch cleanups from browser storage');
  }
}

async function requestDiscard(
  attemptId: string,
  fetchImpl: typeof fetch,
): Promise<number> {
  const hung = new AbortController();
  const timer = setTimeout(() => hung.abort(), DISCARD_ANSWER_MS);
  try {
    const response = await fetchImpl('/api/forces', {
      method: 'DELETE',
      headers: apiJsonHeaders(),
      body: JSON.stringify({ attemptId }),
      signal: hung.signal,
    });
    const reply = (await response.json()) as {
      readonly success?: unknown;
      readonly attemptId?: unknown;
    } | null;
    if (response.ok && reply?.success === true && reply.attemptId === attemptId)
      setPending(attemptId, false);
    return response.status;
  } catch {
    return 0;
  } finally {
    clearTimeout(timer);
  }
}

/** The caller waits only for a prompt answer. The asking then goes on without it. */
function discard(attemptId: string, fetchImpl: typeof fetch): Promise<void> {
  if (active.has(attemptId)) return Promise.resolve();
  active.add(attemptId);
  const failed = 'Could not take back what was not used';
  let tries = 0;
  const ask = async () => {
    tries += 1;
    const status = await requestDiscard(attemptId, fetchImpl);
    // A different server at this address cannot acknowledge the attempt.
    if ((status >= 200 && status < 300) || status === 404) return;
    // No answer, or a server in trouble, which may be over soon.
    if ((status === 0 || status >= 500) && tries < DISCARD_TRIES)
      throw new NoAnswerError(failed);
    throw new Error(`${failed} (${status})`);
  };
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, DISCARD_WAIT_MS);
    untilAnswered(ask, () => resolve())
      .catch((error) => logger.error(`${failed}:`, error))
      .finally(() => {
        active.delete(attemptId);
        clearTimeout(timer);
        resolve();
      });
  });
}
