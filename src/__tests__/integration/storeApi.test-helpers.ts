/**
 * Sends the force and encounter stores' requests to the real API handlers. A URL with no
 * route file answers 404, as the app does.
 */
import type { NextApiHandler, NextApiRequest, NextApiResponse } from 'next';

import encounterHandler from '@/pages/api/encounters/[id]';
import opponentHandler from '@/pages/api/encounters/[id]/opponent-force';
import playerHandler from '@/pages/api/encounters/[id]/player-force';
import templateHandler from '@/pages/api/encounters/[id]/template';
import encountersHandler from '@/pages/api/encounters/index';
import forceHandler from '@/pages/api/forces/[id]';
import cloneHandler from '@/pages/api/forces/[id]/clone';
import validateHandler from '@/pages/api/forces/[id]/validate';
import assignmentHandler from '@/pages/api/forces/assignments/[id]';
import swapHandler from '@/pages/api/forces/assignments/swap';
import forcesHandler from '@/pages/api/forces/index';
import pilotsHandler from '@/pages/api/pilots/index';
import { ASK_AGAIN_AFTER_MS } from '@/utils/loadJson';

const ROUTES: readonly [RegExp, NextApiHandler][] = [
  [/^\/api\/encounters$/, encountersHandler],
  [/^\/api\/encounters\/([^/]+)\/player-force$/, playerHandler],
  [/^\/api\/encounters\/([^/]+)\/opponent-force$/, opponentHandler],
  [/^\/api\/encounters\/([^/]+)\/template$/, templateHandler],
  [/^\/api\/encounters\/([^/]+)$/, encounterHandler],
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
  let payload = JSON.stringify({ error: 'Not Found' });
  const route = ROUTES.find(([pattern]) => pattern.test(url));
  const reply = () =>
    ({
      ok: status < 300,
      status,
      json: async () => JSON.parse(payload),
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
      payload = JSON.stringify(body);
      return res;
    },
    setHeader: () => res,
  };
  await route[1](
    {
      method: init?.method ?? 'GET',
      query: { id: route[0].exec(url)?.[1] },
      headers: Object.fromEntries(new Headers(init?.headers)),
      body: init?.body ? JSON.parse(String(init.body)) : undefined,
    } as unknown as NextApiRequest,
    res as unknown as NextApiResponse,
  );
  return reply();
}

let withoutPauses: typeof window.setTimeout | undefined;

/**
 * The pauses before a silent server is asked again take no time, until
 * jest.restoreAllMocks. The spy is only there to be restored: Testing Library
 * takes a spied setTimeout for fake timers and would advance the real clock.
 */
export function skipPauses(): void {
  const { setTimeout } = window;
  if (setTimeout === withoutPauses) return;
  jest.spyOn(window, 'setTimeout');
  withoutPauses = ((run: () => void, ms?: number) =>
    setTimeout(
      run,
      ms === ASK_AGAIN_AFTER_MS ? 0 : ms,
    )) as typeof window.setTimeout;
  window.setTimeout = withoutPauses;
}

/**
 * Cuts the connection at the next change: `stored` says whether the server got
 * it before that. The first request after it fails as well. `changes` holds
 * every change sent since.
 */
export function cutNextChange(stored: boolean): {
  readonly changes: string[];
} {
  skipPauses();
  const changes: string[] = [];
  let cuts = 2;
  global.fetch = (async (url: string, init?: RequestInit) => {
    if (init?.method) changes.push(`${init.method} ${url}`);
    if (cuts === 0 || (cuts === 2 && !init?.method)) return appFetch(url, init);
    if (cuts === 2 && stored) await appFetch(url, init);
    cuts--;
    throw new TypeError('Failed to fetch');
  }) as typeof fetch;
  return { changes };
}
