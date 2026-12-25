/** What a person reads when a request broke: what failed and what to do. */
function brokenRequest(failed: string): string {
  return `${failed}. Check that MekStation is running, then try again.`;
}

/**
 * The text for an answer that is not OK. The server's own words count when it
 * refused on purpose (4xx, 503); a crash carries an exception text or a bare
 * "Internal Server Error", which `failed` ("The pilots could not be loaded")
 * replaces.
 */
export async function refusalText(
  response: Response,
  failed: string,
): Promise<string> {
  const { status } = response;
  if (status < 500 || status === 503) {
    const body = (await response.json().catch(() => null)) as {
      error?: unknown;
    } | null;
    if (typeof body?.error === 'string' && body.error) return body.error;
  }
  return brokenRequest(failed);
}

/**
 * A request that answers OK or fails with an Error whose message can be shown
 * as it is, be it no connection, a timeout or a refusal.
 */
export async function requestOk(
  failed: string,
  ...request: Parameters<typeof fetch>
): Promise<Response> {
  const response = await fetch(...request).catch(() => {
    throw new Error(brokenRequest(failed));
  });
  if (response.ok) return response;
  throw new Error(await refusalText(response, failed));
}

/** `requestOk` for JSON; an answer that cannot be read fails the same way. */
export async function loadJson<T>(
  failed: string,
  ...request: Parameters<typeof fetch>
): Promise<T> {
  const response = await requestOk(failed, ...request);
  return response.json().catch(() => {
    throw new Error(brokenRequest(failed));
  }) as Promise<T>;
}
