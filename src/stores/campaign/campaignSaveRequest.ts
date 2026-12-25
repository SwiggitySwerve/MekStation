/**
 * Sends a campaign save, gzipped where the browser can. A save is the whole
 * campaign as JSON and packs to about a tenth, which is most of the wait on a
 * slow link. The server takes both forms (`acceptPackedBody`).
 *
 * Packing takes a moment, and a page can close in it. The page close cannot
 * wait, so it calls `sendWaitingSavesNow`, which sends the same save plain
 * within the event. Each save is sent once, in one form or the other.
 */

/** Sends each save that is still being packed, plain. */
const waitingSaves = new Set<() => void>();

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
): Promise<Response> {
  const send = (
    body: BodyInit,
    encoding?: Record<string, string>,
  ): Promise<Response> =>
    fetch(url, { method: 'PUT', headers: { ...headers, ...encoding }, body });

  if (typeof CompressionStream === 'undefined') return send(json);
  return new Promise((resolve) => {
    const sendPlain = (): void => {
      if (waitingSaves.delete(sendPlain)) resolve(send(json));
    };
    waitingSaves.add(sendPlain);
    gzip(json).then((packed) => {
      if (waitingSaves.delete(sendPlain))
        resolve(send(packed, { 'Content-Encoding': 'gzip' }));
    }, sendPlain);
  });
}

/** For a page that is closing: send what is still being packed, without waiting. */
export function sendWaitingSavesNow(): void {
  for (const sendPlain of waitingSaves) sendPlain();
}
