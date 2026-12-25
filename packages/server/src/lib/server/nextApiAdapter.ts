/**
 * Runs a Next API route handler on Node's own request and response.
 *
 * It covers what the handlers in src/pages/api use: `query`, `cookies`, `body`
 * (with each file's `config.api.bodyParser`), `status` and `json`. The answers
 * match Next's: body limits and their messages (`requestBody.ts`), ETag and
 * 304, and the plain text of a refused or failed request. The rest of Next's response API throws,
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

import { logger } from '@/utils/logger';

import {
  ApiRequestError,
  DEFAULT_BODY_LIMIT,
  parseBody,
  sendPlainError,
} from './requestBody';

export interface IApiRouteModule {
  readonly default: NextApiHandler;
  readonly config?: PageConfig;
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
