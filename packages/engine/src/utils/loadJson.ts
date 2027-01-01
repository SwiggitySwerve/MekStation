/** What a person reads when a request broke: what failed and what to do. */
export function brokenRequest(failed: string): string {
  return `${failed}. Check that MekStation is running, then try again.`;
}

/** There was no answer, or only a part of one: the connection was cut. */
export class NoAnswerError extends Error {
  constructor(readonly failed: string) {
    super(brokenRequest(failed));
  }
}

/**
 * The text for an answer that is not OK. The server's own words count when it
 * refused on purpose (4xx, 503); a crash carries an exception text or a bare
 * "Internal Server Error", which `failed` ("The pilots could not be loaded")
 * replaces.
 */
export async function refusalText(
  response: Pick<Response, 'status' | 'json'>,
  failed: string,
): Promise<string> {
  const { status } = response;
  // Read it in any case: a request whose body nobody reads stays open.
  const body = (await response.json().catch(() => null)) as {
    error?: unknown;
  } | null;
  if (
    (status < 500 || status === 503) &&
    typeof body?.error === 'string' &&
    body.error
  )
    return body.error;
  return brokenRequest(failed);
}

/**
 * Any answer, for a caller that reads its status; without one (no connection,
 * a timeout) it fails with an Error whose message can be shown as it is.
 */
export function sendRequest(
  failed: string,
  ...request: Parameters<typeof fetch>
): Promise<Response> {
  return fetch(...request).catch(() => {
    throw new NoAnswerError(failed);
  });
}

/** The JSON of an OK answer; a refused or unreadable one fails the same way. */
export async function readJson<T>(
  failed: string,
  response: Response,
): Promise<T> {
  if (!response.ok) throw new Error(await refusalText(response, failed));
  return response.json().catch((error: Error) => {
    // A whole answer that is not JSON stays that way; a cut one does not.
    throw error.name === 'SyntaxError'
      ? new Error(brokenRequest(failed))
      : new NoAnswerError(failed);
  }) as Promise<T>;
}

/** A request that answers OK or fails the same way. */
export async function requestOk(
  failed: string,
  ...request: Parameters<typeof fetch>
): Promise<Response> {
  const response = await sendRequest(failed, ...request);
  if (response.ok) return response;
  throw new Error(await refusalText(response, failed));
}

/** A request for JSON. */
export async function loadJson<T>(
  failed: string,
  ...request: Parameters<typeof fetch>
): Promise<T> {
  return readJson<T>(failed, await sendRequest(failed, ...request));
}

export const ASK_AGAIN_AFTER_MS = 2000;

/**
 * Asks until there is an answer, so what waits for it recovers from a lost
 * connection by itself. `noAnswer` gets a sentence to show each time there was
 * none. A refusal is an answer: it fails at once, as does an aborted `signal`.
 */
export async function untilAnswered<T>(
  ask: () => Promise<T>,
  noAnswer: (sentence: string) => void,
  signal?: AbortSignal,
): Promise<T> {
  for (;;) {
    try {
      return await ask();
    } catch (error) {
      if (!(error instanceof NoAnswerError) || signal?.aborted) throw error;
      noAnswer(
        `${error.failed}. Check that MekStation is running. Trying again…`,
      );
    }
    await new Promise((resolve) => setTimeout(resolve, ASK_AGAIN_AFTER_MS));
    signal?.throwIfAborted();
  }
}
