/**
 * Sends a campaign save, gzipped where the browser can. A save is the whole
 * campaign as JSON and packs to about a tenth, which is most of the wait on a
 * slow link. The server takes both forms (`acceptPackedBody`).
 *
 * Packing takes a moment, and a page can close in it. The page close cannot
 * wait: its own save goes in place of the one being packed
 * (`replaceWaitingSave`), or that one is sent plain within the event
 * (`sendWaitingSavesNow`). Each save is sent once, unless an older server
 * refuses the packed form: then the plain one follows.
 */

/**
 * A fetch or body reader can ignore cancellation. Free the save queue as soon
 * as the caller leaves or a check expires. The caller guards any later effects.
 */
export function releaseOnAbort<T>(
  read: Promise<T>,
  signal: AbortSignal | undefined,
  cancelled: T,
): Promise<T> {
  if (!signal) return read;
  let cancel!: () => void;
  const aborted = new Promise<T>((resolve) => {
    cancel = () => resolve(cancelled);
    if (signal.aborted) cancel();
    else signal.addEventListener('abort', cancel, { once: true });
  });
  return Promise.race([aborted, read]).finally(() =>
    signal.removeEventListener('abort', cancel),
  );
}

interface IWaitingSave {
  readonly url: string;
  readonly sendPlain: () => Promise<Response>;
  /** Ends the wait with this request; does nothing once it has ended. */
  readonly finish: (request: () => Promise<Response>) => void;
}

/** The saves that are still being packed. */
const waitingSaves = new Set<IWaitingSave>();

function gzip(text: string): Promise<ArrayBuffer> {
  const packed = new Blob([text])
    .stream()
    .pipeThrough(new CompressionStream('gzip'));
  return new Response(packed).arrayBuffer();
}

/** PUT `json` to `url`. Resolves and rejects as the `fetch` it sends does. */
export function putCampaignSave(
  url: string,
  headers: Readonly<Record<string, string>>,
  json: string,
  delivery?: { readonly signal: AbortSignal; sent(): void },
): Promise<Response> {
  const send = async (
    body: BodyInit,
    encoding?: Record<string, string>,
  ): Promise<Response> => {
    // A closing flush can replace this save while it is being compressed.
    // Only the request that actually leaves may look up its own receipt.
    delivery?.signal.throwIfAborted();
    delivery?.sent();
    return fetch(url, {
      method: 'PUT',
      headers: { ...headers, ...encoding },
      body,
      ...(delivery && { signal: delivery.signal }),
    });
  };
  const sendPlain = (): Promise<Response> => send(json);
  if (typeof CompressionStream === 'undefined') return sendPlain();

  // A server that cannot unpack a body answers 400 and has stored nothing.
  const sendPacked = async (packed: ArrayBuffer): Promise<Response> => {
    const answer = await send(packed, { 'Content-Encoding': 'gzip' });
    return answer.status === 400 ? sendPlain() : answer;
  };
  return new Promise((resolve) => {
    const waiting: IWaitingSave = {
      url,
      sendPlain,
      finish: (request) => {
        if (!waitingSaves.delete(waiting)) return;
        delivery?.signal.removeEventListener('abort', cancelled);
        resolve(request());
      },
    };
    const cancelled = () =>
      waiting.finish(() => Promise.reject(delivery?.signal.reason));
    delivery?.signal.addEventListener('abort', cancelled, { once: true });
    waitingSaves.add(waiting);
    gzip(json).then(
      (packed) => waiting.finish(() => sendPacked(packed)),
      () => waiting.finish(sendPlain),
    );
  });
}

/**
 * For the save of a closing page. A save to the same `url` that is still being
 * packed is older and would be refused after it, or make the server refuse it:
 * it is not sent, and `answer` is its answer too.
 */
export function replaceWaitingSave(
  url: string,
  answer: Promise<Response>,
): void {
  for (const waiting of waitingSaves)
    if (waiting.url === url) waiting.finish(() => answer);
}

/** For a closing page: send what is still being packed, without waiting. */
export function sendWaitingSavesNow(): void {
  for (const { finish, sendPlain } of waitingSaves) finish(sendPlain);
}
