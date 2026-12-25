/**
 * Sends the Forces screens' requests to the real API handlers. A URL with no
 * route file answers 404, as the app does.
 */
import type { NextApiHandler, NextApiRequest, NextApiResponse } from 'next';

import forceHandler from '@/pages/api/forces/[id]';
import cloneHandler from '@/pages/api/forces/[id]/clone';
import validateHandler from '@/pages/api/forces/[id]/validate';
import assignmentHandler from '@/pages/api/forces/assignments/[id]';
import swapHandler from '@/pages/api/forces/assignments/swap';
import forcesHandler from '@/pages/api/forces/index';
import pilotsHandler from '@/pages/api/pilots/index';

const ROUTES: readonly [RegExp, NextApiHandler][] = [
  [/^\/api\/pilots$/, pilotsHandler],
  [/^\/api\/forces$/, forcesHandler],
  [/^\/api\/forces\/assignments\/swap$/, swapHandler],
  [/^\/api\/forces\/assignments\/([^/]+)$/, assignmentHandler],
  [/^\/api\/forces\/([^/]+)\/clone$/, cloneHandler],
  [/^\/api\/forces\/([^/]+)\/validate$/, validateHandler],
  [/^\/api\/forces\/([^/]+)$/, forceHandler],
];

export async function appFetch(
  url: string,
  init?: RequestInit,
): Promise<Response> {
  let status = 200;
  let payload: unknown = { error: 'Not Found' };
  const route = ROUTES.find(([pattern]) => pattern.test(url));
  const reply = () =>
    ({
      ok: status < 300,
      status,
      json: async () => payload,
    }) as Response;
  if (!route) {
    status = 404;
    return reply();
  }
  const res = {
    status(code: number) {
      status = code;
      return res;
    },
    json(body: unknown) {
      payload = body;
      return res;
    },
    setHeader: () => res,
  };
  await route[1](
    {
      method: init?.method ?? 'GET',
      query: { id: route[0].exec(url)?.[1] },
      body: init?.body ? JSON.parse(String(init.body)) : undefined,
    } as unknown as NextApiRequest,
    res as unknown as NextApiResponse,
  );
  return reply();
}
