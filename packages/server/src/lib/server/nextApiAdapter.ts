/**
 * Runs a Next API route handler on Node's own request and response.
 *
 * It covers what the handlers in src/pages/api use: `query`, `cookies`, `body`
 * (with each file's `config.api.bodyParser`), `status` and `json`. The answers
 * match Next's: body limits and their messages, ETag and 304, and the plain
 * text of a refused or failed request. The rest of Next's response API throws,
 * so a handler that starts to need it says so instead of misbehaving.
 */
import type {
  NextApiHandler,
  NextApiRequest,
  NextApiResponse,
  PageConfig,
} from 'next';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { ParsedUrlQuery } from 'node:querystring';

import { createHash } from 'node:crypto';
import { parse as parseForm } from 'node:querystring';

import { itemAt } from '@/utils/indexed';
import { logger } from '@/utils/logger';

export interface IApiRouteModule {
  readonly default: NextApiHandler;
  readonly config?: PageConfig;
}

type SizeLimit = NonNullable<
  Exclude<NonNullable<PageConfig['api']>['bodyParser'], false | undefined>
>['sizeLimit'];

const DEFAULT_BODY_LIMIT = '1mb';

/** A request refused before its handler runs, answered as plain text. */
class ApiRequestError extends Error {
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

/** The body as Next hands it over: JSON, a form, or the text itself. */
async function parseBody(
  req: IncomingMessage,
  limit: NonNullable<SizeLimit>,
): Promise<unknown> {
  const contentType = req.headers['content-type'] ?? 'text/plain';
  const type = itemAt(contentType.split(';', 1), 0).trim().toLowerCase();
  const charset = /;\s*charset\s*=\s*"?([^\s;"]+)/i.exec(contentType)?.[1];
  const text = decodeText(await readBody(req, limit), charset ?? 'utf-8');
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

/** The Cookie header as a map; the first of two cookies with one name wins. */
function parseCookies(header: string | undefined): Record<string, string> {
  const cookies = new Map<string, string>();
  for (const pair of (header ?? '').split(';')) {
    const at = pair.indexOf('=');
    if (at === -1) continue;
    const name = pair.slice(0, at).trim();
    if (cookies.has(name)) continue;
    const raw = pair
      .slice(at + 1)
      .trim()
      .replace(/^"(.*)"$/, '$1');
    let value = raw;
    try {
      value = decodeURIComponent(raw);
    } catch {
      // Not percent-encoded: the text itself is the value.
    }
    cookies.set(name, value);
  }
  return Object.fromEntries(cookies);
}

/** Whether the caller already holds the answer this ETag names. */
function holdsCurrentAnswer(req: IncomingMessage, etag: string): boolean {
  const held = req.headers['if-none-match'];
  if (!held || /\bno-cache\b/.test(req.headers['cache-control'] ?? '')) {
    return false;
  }
  return held
    .split(',')
    .map((entry) => entry.trim().replace(/^W\//, ''))
    .some((entry) => entry === '*' || entry === etag);
}

function sendJsonText(
  req: IncomingMessage,
  res: ServerResponse,
  text: string | undefined,
): void {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  if (text === undefined) {
    res.end();
    return;
  }
  if (res.statusCode === 204 || res.statusCode === 304) {
    res.removeHeader('Content-Type');
    res.end();
    return;
  }
  const etag = `"${createHash('sha1').update(text).digest('base64url')}"`;
  res.setHeader('ETag', etag);
  if (holdsCurrentAnswer(req, etag)) {
    res.statusCode = 304;
    res.end();
    return;
  }
  res.setHeader('Content-Length', Buffer.byteLength(text));
  res.end(text);
}

function unsupported(name: string): () => never {
  return () => {
    throw new Error(
      `res.${name} is not available in the server without Next; add it to nextApiAdapter.ts`,
    );
  };
}

function adaptResponse(
  req: IncomingMessage,
  res: ServerResponse,
): NextApiResponse {
  const apiRes: NextApiResponse = Object.assign(res, {
    status(statusCode: number): NextApiResponse {
      res.statusCode = statusCode;
      return apiRes;
    },
    json(body: unknown): void {
      sendJsonText(req, res, JSON.stringify(body));
    },
    send: unsupported('send'),
    redirect: unsupported('redirect'),
    revalidate: unsupported('revalidate'),
    setDraftMode: unsupported('setDraftMode'),
    setPreviewData: unsupported('setPreviewData'),
    clearPreviewData: unsupported('clearPreviewData'),
  });
  return apiRes;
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

/** Run one route. Never rejects: a handler that throws answers 500. */
export async function runApiRoute(
  route: IApiRouteModule,
  req: IncomingMessage,
  res: ServerResponse,
  query: ParsedUrlQuery,
): Promise<void> {
  try {
    const bodyParser = route.config?.api?.bodyParser;
    const apiReq: NextApiRequest = Object.assign(req, {
      query,
      cookies: parseCookies(req.headers.cookie),
      env: {},
      body:
        bodyParser === false
          ? undefined
          : await parseBody(req, bodyParser?.sizeLimit ?? DEFAULT_BODY_LIMIT),
    });
    await route.default(apiReq, adaptResponse(req, res));
  } catch (error) {
    if (error instanceof ApiRequestError) {
      sendPlainError(res, error.statusCode, error.message);
      return;
    }
    logger.error(error);
    sendPlainError(res, 500, 'Internal Server Error');
  }
}
