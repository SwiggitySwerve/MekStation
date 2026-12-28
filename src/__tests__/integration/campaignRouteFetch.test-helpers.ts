/** `fetch` for suites that send campaign requests to the real route in process. */
import type { NextApiRequest, NextApiResponse } from 'next';

import { createMocks, type Body, type RequestMethod } from 'node-mocks-http';

import campaignHandler from '@/pages/api/campaigns/[id]';

/** Answers `/api/campaigns/:id` with the route's own reply; anything else is 404. */
export async function send(url: string, init?: RequestInit): Promise<Response> {
  const [, id] = /^\/api\/campaigns\/([^/]+)$/.exec(url) ?? [];
  if (!id)
    return { ok: false, status: 404, json: async () => ({}) } as Response;
  const { req, res } = createMocks<NextApiRequest, NextApiResponse>({
    method: (init?.method ?? 'GET') as RequestMethod,
    query: { id: decodeURIComponent(id) },
    headers: Object.fromEntries(new Headers(init?.headers)),
    body: init?.body ? (JSON.parse(String(init.body)) as Body) : undefined,
  });
  await campaignHandler(req, res);
  const status = res._getStatusCode();
  const body = res._getJSONData() as unknown;
  return { ok: status < 300, status, json: async () => body } as Response;
}
