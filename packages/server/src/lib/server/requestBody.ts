/**
 * Reads the body of an API request as Next's own body parser does: the same
 * limits, messages and results. The server without Next reads every body here
 * (`nextApiAdapter.ts`), and under both servers so does a route that takes a
 * packed body (`acceptPackedBody`), which Next's parser cannot unpack.
 */
import type {
  NextApiHandler,
  NextApiRequest,
  NextApiResponse,
  PageConfig,
} from 'next';
import type { IncomingMessage, ServerResponse } from 'node:http';

import { parse as parseForm } from 'node:querystring';
import { gunzipSync } from 'node:zlib';

import { itemAt } from '@/utils/indexed';

type SizeLimit = NonNullable<
  Exclude<NonNullable<PageConfig['api']>['bodyParser'], false | undefined>
>['sizeLimit'];

export const DEFAULT_BODY_LIMIT = '1mb';

/** A request refused before its handler runs, answered as plain text. */
export class ApiRequestError extends Error {
  constructor(
    readonly statusCode: number,
    message: string,
  ) {
    super(message);
  }
}

/** Bytes of a `sizeLimit`: a number, or a number of kb or mb. */
export function bodyLimitBytes(limit: NonNullable<SizeLimit>): number {
  if (typeof limit === 'number') return limit;
  const match = /^(\d+)(kb|mb)$/i.exec(limit);
  if (!match) throw new Error(`Unsupported body size limit: ${limit}`);
  return (
    Number(match[1]) *
    (itemAt(match, 2).toLowerCase() === 'kb' ? 1024 : 1024 ** 2)
  );
}

/**
 * Read the whole body, refusing it at the first byte past the limit. The
 * request is paused rather than destroyed, so the refusal can still be sent.
 */
function readBody(
  req: IncomingMessage,
  limit: NonNullable<SizeLimit>,
): Promise<Buffer> {
  const maxBytes = bodyLimitBytes(limit);
  const tooLarge = () =>
    new ApiRequestError(413, `Body exceeded ${limit} limit`);
  if (Number(req.headers['content-length']) > maxBytes) {
    return Promise.reject(tooLarge());
  }
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let received = 0;
    const settle = (finish: () => void): void => {
      req.off('data', onData).off('end', onEnd);
      req.off('aborted', onFailure).off('error', onFailure);
      finish();
    };
    const onData = (chunk: Buffer): void => {
      received += chunk.length;
      chunks.push(chunk);
      if (received <= maxBytes) return;
      req.pause();
      settle(() => reject(tooLarge()));
    };
    const onEnd = (): void => settle(() => resolve(Buffer.concat(chunks)));
    const onFailure = (): void =>
      settle(() => reject(new ApiRequestError(400, 'Invalid body')));
    req.on('data', onData).on('end', onEnd);
    req.on('aborted', onFailure).on('error', onFailure);
  });
}

function decodeText(body: Buffer, charset: string): string {
  try {
    return new TextDecoder(charset).decode(body);
  } catch {
    throw new ApiRequestError(400, 'Invalid body');
  }
}

/**
 * Unpack a gzip body, synchronously: waiting for a zlib thread would give a
 * later save more time to overtake this one. zlib stops at the first byte past
 * the limit, so a small body that unpacks to a huge one never takes more memory
 * than a plain one.
 */
function unpack(packed: Buffer, limit: NonNullable<SizeLimit>): Buffer {
  try {
    return gunzipSync(packed, { maxOutputLength: bodyLimitBytes(limit) });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ERR_BUFFER_TOO_LARGE') {
      throw new ApiRequestError(413, `Body exceeded ${limit} limit`);
    }
    throw new ApiRequestError(400, 'Invalid body');
  }
}

/** The body as Next hands it over: JSON, a form, or the text itself. */
export async function parseBody(
  req: IncomingMessage,
  limit: NonNullable<SizeLimit>,
  packed = false,
): Promise<unknown> {
  const contentType = req.headers['content-type'] ?? 'text/plain';
  const type = itemAt(contentType.split(';', 1), 0).trim().toLowerCase();
  const charset = /;\s*charset\s*=\s*"?([^\s;"]+)/i.exec(contentType)?.[1];
  const sent = await readBody(req, limit);
  const body = packed ? unpack(sent, limit) : sent;
  const text = decodeText(body, charset ?? 'utf-8');
  if (type === 'application/x-www-form-urlencoded') return parseForm(text);
  if (type !== 'application/json' && type !== 'application/ld+json') {
    return text;
  }
  if (text.length === 0) return {};
  try {
    return JSON.parse(text);
  } catch {
    throw new ApiRequestError(400, 'Invalid JSON');
  }
}

/** Answer a refusal or a failure as Next does: the reason as plain text. */
export function sendPlainError(
  res: ServerResponse,
  statusCode: number,
  message: string,
): void {
  res.statusCode = statusCode;
  res.statusMessage = message;
  res.end(message);
}

/** Whether a request carries a body: it then says how long, or that it is chunked. */
function declaresBody({ headers }: IncomingMessage): boolean {
  return (
    headers['content-length'] !== undefined ||
    headers['transfer-encoding'] !== undefined
  );
}

/**
 * A handler that also takes the body of a PUT gzipped (`Content-Encoding:
 * gzip`); a guest at the home door sends none (`homeDoorCampaign.ts`). The
 * limit holds for the body as sent and as unpacked. The handler sees `req.body`
 * as if it had been sent plain, and does not run for a body that is refused.
 *
 * The route must export `config.api.bodyParser` as false, or Next reads the
 * body first. A `req.body` that is already there is kept, as Next keeps it, and
 * a request without a body is not read.
 */
export function acceptPackedBody<T>(
  limit: NonNullable<SizeLimit>,
  handler: NextApiHandler<T>,
): (req: NextApiRequest, res: NextApiResponse<T>) => Promise<void> {
  return async (req, res) => {
    if (req.body === undefined && declaresBody(req)) {
      const packed =
        req.method === 'PUT' &&
        req.headers['content-encoding']?.trim().toLowerCase() === 'gzip';
      try {
        req.body = await parseBody(req, limit, packed);
      } catch (error) {
        if (!(error instanceof ApiRequestError)) throw error;
        sendPlainError(res, error.statusCode, error.message);
        return;
      }
    }
    await handler(req, res);
  };
}
