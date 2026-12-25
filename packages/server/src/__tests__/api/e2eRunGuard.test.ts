/**
 * Who the four Playwright-only routes let in: only a request that names the
 * run id the server was started with, on a server in E2E mode. Everyone else
 * gets the 404 of a route that does not exist.
 */

import type { NextApiHandler, NextApiRequest, NextApiResponse } from 'next';

import { createMocks } from 'node-mocks-http';

import faultRoute from '@/api-routes/e2eFaultRoute';
import probeRoute from '@/api-routes/e2ePerformanceProbeRoute';
import tokenTtlRoute from '@/api-routes/e2eTokenTtlRoute';
import vaultIdentityRoute from '@/pages/api/e2e/vault-identity';

jest.mock('@/services/vault/IdentityRepository', () => ({
  getIdentityRepository: () => ({ getActive: async () => null }),
}));

const RUN = 'this-run';

interface IAsk {
  readonly headers?: Record<string, string>;
  readonly query?: Record<string, string | string[]>;
  readonly body?: Record<string, unknown>;
}

const inHeader = (id: string) => ({
  headers: { 'x-playwright-e2e-run-id': id },
});

async function statusOf(route: NextApiHandler, ask: IAsk): Promise<number> {
  const { req, res } = createMocks<NextApiRequest, NextApiResponse>({
    method: 'GET',
    ...ask,
  });
  await route(req, res);
  return res._getStatusCode();
}

const routes: [string, NextApiHandler][] = [
  ['fault', faultRoute],
  ['performance probe', probeRoute],
  ['token lifetime', tokenTtlRoute],
  ['vault identity', vaultIdentityRoute],
];

describe.each(routes)('the %s route', (name, route) => {
  const savedMode = process.env.NEXT_PUBLIC_E2E_MODE;
  const savedRun = process.env.PLAYWRIGHT_E2E_RUN_ID;

  beforeEach(() => {
    process.env.NEXT_PUBLIC_E2E_MODE = 'true';
    process.env.PLAYWRIGHT_E2E_RUN_ID = RUN;
  });

  afterEach(() => {
    process.env.NEXT_PUBLIC_E2E_MODE = savedMode;
    process.env.PLAYWRIGHT_E2E_RUN_ID = savedRun;
  });

  it.each<[string, IAsk]>([
    ['in the header', inHeader(RUN)],
    ['in the query', { query: { runId: RUN } }],
    ['first in a repeated query', { query: { runId: [RUN, 'other'] } }],
    [
      'in the header, with another in the query',
      { ...inHeader(RUN), query: { runId: 'other' } },
    ],
  ])('lets in the run id %s', async (_where, ask) => {
    expect(await statusOf(route, ask)).toBe(200);
  });

  it.each<[string, IAsk]>([
    ['no run id', {}],
    ['another run id in the header', inHeader('other')],
    ['another run id in the query', { query: { runId: 'other' } }],
    ['another run id in the body', { body: { runId: 'other' } }],
    ['a body run id that is no text', { body: { runId: [RUN] } }],
    [
      'another run id in the header, with the right one in query and body',
      { ...inHeader('other'), query: { runId: RUN }, body: { runId: RUN } },
    ],
    [
      'another run id in the query, with the right one in the body',
      { query: { runId: 'other' }, body: { runId: RUN } },
    ],
    [
      'the right run id second in a repeated query',
      { query: { runId: ['other', RUN] } },
    ],
  ])('refuses %s', async (_what, ask) => {
    expect(await statusOf(route, ask)).toBe(404);
  });

  it('refuses the right run id outside E2E mode', async () => {
    process.env.NEXT_PUBLIC_E2E_MODE = 'false';
    expect(await statusOf(route, inHeader(RUN))).toBe(404);
  });

  it('refuses everyone when the server has no run id', async () => {
    delete process.env.PLAYWRIGHT_E2E_RUN_ID;
    expect(await statusOf(route, {})).toBe(404);
    expect(await statusOf(route, inHeader('undefined'))).toBe(404);
  });

  // The routes differ in the two cases below; each keeps its own answer.
  it('reads the run id from the body, except the probe', async () => {
    expect(await statusOf(route, { body: { runId: RUN } })).toBe(
      name === 'performance probe' ? 404 : 200,
    );
  });

  it('refuses an empty run id when the server has an empty one, except the token lifetime', async () => {
    process.env.PLAYWRIGHT_E2E_RUN_ID = '';
    expect(await statusOf(route, inHeader(''))).toBe(
      name === 'token lifetime' ? 200 : 404,
    );
  });
});
