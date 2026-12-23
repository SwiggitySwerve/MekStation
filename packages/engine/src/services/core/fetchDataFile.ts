/**
 * Fetches a data file, asking a second time when the browser drops the
 * request without an answer. Chromium does that to requests still waiting for
 * a connection, even to this machine, whenever any network address changes
 * (net::ERR_NETWORK_CHANGED: a VPN, Wi-Fi or container starting). An HTTP
 * error is an answer and is not asked again, nor is a request `signal` ended.
 */
export async function fetchDataFile(
  url: string,
  signal?: AbortSignal,
): Promise<Response> {
  const ask = (): Promise<Response> =>
    signal ? fetch(url, { signal }) : fetch(url);
  try {
    return await ask();
  } catch (error) {
    if (signal?.aborted) throw error;
    return ask();
  }
}
