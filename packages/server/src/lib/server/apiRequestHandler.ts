/**
 * Routes a request to a file of src/pages/api the way Next does: `[name]` in a
 * path is one segment, decoded into `query`, and a fixed segment wins over it.
 */
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { ParsedUrlQuery } from 'node:querystring';

import { runApiRoute, type IApiRouteModule } from '@/lib/server/nextApiAdapter';
import { bodyLimitBytes, sendPlainError } from '@/lib/server/requestBody';
import { itemAt } from '@/utils/indexed';

import type { IRequestUrl } from './multiplayerHttpServer';

/** A URL path such as `/api/forces/[id]`, and the route file behind it. */
export type ApiRoute = readonly [path: string, file: IApiRouteModule];

interface IRoutePattern {
  readonly segments: readonly string[];
  readonly file: IApiRouteModule;
}

interface IRouteMatch {
  readonly file: IApiRouteModule;
  /** The still-encoded text of each `[name]` segment. */
  readonly params: ReadonlyArray<readonly [name: string, raw: string]>;
}

function paramName(segment: string): string | undefined {
  return /^\[(\w+)\]$/.exec(segment)?.[1];
}

/** Refuse at start-up what would otherwise fail on the first request. */
function compileRoute([path, file]: ApiRoute): IRoutePattern {
  const segments = path.split('/');
  const unknown = segments.find(
    (segment) => /[[\]]/.test(segment) && !paramName(segment),
  );
  if (unknown) throw new Error(`Unsupported route segment in ${path}`);
  const bodyParser = file.config?.api?.bodyParser;
  if (bodyParser && bodyParser.sizeLimit !== undefined) {
    bodyLimitBytes(bodyParser.sizeLimit);
  }
  return { segments, file };
}

/** Sorts a fixed segment before a `[name]` in the same place. */
function specificity(route: IRoutePattern): string {
  return route.segments
    .map((segment) => (paramName(segment) ? '1' : '0'))
    .join('');
}

function matchRoute(
  routes: readonly IRoutePattern[],
  pathname: string,
): IRouteMatch | null {
  const parts = pathname.split('/');
  for (const { segments, file } of routes) {
    if (segments.length !== parts.length) continue;
    const params: Array<readonly [string, string]> = [];
    const matches = segments.every((segment, index) => {
      const name = paramName(segment);
      if (!name) return segment === parts[index];
      const part = itemAt(parts, index);
      params.push([name, part]);
      return part.length > 0;
    });
    if (matches) return { file, params };
  }
  return null;
}

function decodeParams(params: IRouteMatch['params']): ParsedUrlQuery | null {
  try {
    return Object.fromEntries(
      params.map(([name, raw]) => [name, decodeURIComponent(raw)]),
    );
  } catch {
    return null;
  }
}

/**
 * Answer every request from `routes`, with `headers` on each answer. A path
 * with a trailing slash is redirected to the route without it, as Next does.
 */
export function createApiRequestHandler({
  routes,
  headers,
}: {
  readonly routes: readonly ApiRoute[];
  readonly headers: ReadonlyArray<{
    readonly key: string;
    readonly value: string;
  }>;
}): (
  req: IncomingMessage,
  res: ServerResponse,
  parsedUrl: IRequestUrl,
) => Promise<void> {
  const patterns = routes
    .map(compileRoute)
    .sort((a, b) => (specificity(a) < specificity(b) ? -1 : 1));

  return async (req, res, parsedUrl) => {
    for (const { key, value } of headers) res.setHeader(key, value);
    const pathname = parsedUrl.pathname;
    const match = matchRoute(patterns, pathname);
    if (match) {
      const params = decodeParams(match.params);
      if (!params) {
        sendPlainError(res, 400, 'Bad Request');
        return;
      }
      await runApiRoute(match.file, req, res, {
        ...parsedUrl.query,
        ...params,
      });
      return;
    }
    const withoutSlash = pathname.replace(/\/$/, '');
    if (withoutSlash !== pathname && matchRoute(patterns, withoutSlash)) {
      const location = `${withoutSlash}${parsedUrl.search}`;
      res.writeHead(308, { Location: location }).end(location);
      return;
    }
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.statusCode = 404;
    res.end(JSON.stringify({ error: 'Not found' }));
  };
}
