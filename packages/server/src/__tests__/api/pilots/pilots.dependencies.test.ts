/** @jest-environment node */
import type { NextApiHandler, NextApiRequest, NextApiResponse } from 'next';

import { createMocks, type RequestOptions } from 'node-mocks-http';

const FORCE_CALCULATIONS = '@/services/forces/ForceRepository.helpers.server';
const CAMPAIGN_CHECKS = '@/lib/campaign/authority/campaignHealth';
const WORKSPACE_GUARD = '@/api-routes/legacySoloWorkspaceGuard';

async function call(
  handler: NextApiHandler,
  code: number,
  request: RequestOptions,
): Promise<unknown> {
  const { req, res } = createMocks<NextApiRequest, NextApiResponse>(request);
  await handler(req, res);
  expect(res._getStatusCode()).toBe(code);
  return res._getJSONData();
}

afterEach(() => {
  jest.dontMock(FORCE_CALCULATIONS);
  jest.dontMock(CAMPAIGN_CHECKS);
  jest.dontMock(WORKSPACE_GUARD);
});

it('opens the roster and its folders without loading force calculations', async () => {
  await jest.isolateModulesAsync(async () => {
    jest.doMock(FORCE_CALCULATIONS, () => {
      throw new Error('A pilot request loaded force calculations');
    });
    const { getSQLiteService, resetSQLiteService } =
      await import('@/services/persistence/SQLiteService');
    const db = getSQLiteService({ path: ':memory:' });
    const missing = { query: { id: 'missing' }, body: {} };
    try {
      const { default: pilots } = await import('@/pages/api/pilots');
      expect(db.isInitialized()).toBe(false);
      expect(await call(pilots, 200, { method: 'GET' })).toEqual({
        pilots: [],
        count: 0,
      });
      expect(db.isInitialized()).toBe(true);
      await call(pilots, 400, { method: 'POST', body: {} });

      const { default: pilot } = await import('@/pages/api/pilots/[id]');
      await call(pilot, 404, { method: 'GET', ...missing });
      const { default: roster } =
        await import('@/pages/api/pilots/campaign-roster');
      await call(roster, 400, { method: 'POST', body: {} });
      const { default: ability } =
        await import('@/pages/api/pilots/[id]/purchase-ability');
      await call(ability, 400, { method: 'POST', ...missing });
      const { default: gunnery } =
        await import('@/pages/api/pilots/[id]/improve-gunnery');
      expect(await call(gunnery, 404, { method: 'POST', ...missing })).toEqual({
        success: false,
        error: 'Pilot missing not found',
      });

      const { default: folders } = await import('@/pages/api/vault/folders');
      expect(await call(folders, 200, { method: 'GET' })).toEqual({
        folders: [],
        total: 0,
      });
      const { default: folder } =
        await import('@/pages/api/vault/folders/[id]');
      expect(await call(folder, 400, { method: 'GET' })).toEqual({
        error: 'Invalid folder ID',
      });
      const { default: items } =
        await import('@/pages/api/vault/folders/[id]/items');
      await call(items, 404, { method: 'GET', ...missing });
      const { default: share } =
        await import('@/pages/api/vault/folders/[id]/share');
      await call(share, 405, { method: 'PUT', ...missing });

      await Promise.all([
        import('@/pages/api/pilots/[id]/improve-piloting'),
        import('@/pages/api/pilots/[id]/buy-edge'),
        import('@/pages/api/pilots/[id]/learn-trade'),
        import('@/pages/api/pilots/[id]/train-command-skill'),
        import('@/pages/api/pilots/[id]/train-trade-skill'),
      ]);
    } finally {
      resetSQLiteService();
    }
  });
});

it('reads, edits and deletes a pilot without loading campaign checks', async () => {
  await jest.isolateModulesAsync(async () => {
    jest.doMock(CAMPAIGN_CHECKS, () => {
      throw new Error('A pilot request loaded campaign checks');
    });
    const { getSQLiteService, resetSQLiteService } =
      await import('@/services/persistence/SQLiteService');
    getSQLiteService({ path: ':memory:' });
    try {
      const { default: pilots } = await import('@/pages/api/pilots');
      const { pilot } = (await call(pilots, 201, {
        method: 'POST',
        body: {
          mode: 'template',
          template: 'regular',
          identity: { name: 'Before' },
        },
      })) as { pilot: { id: string } };
      const query = { id: pilot.id };
      const { default: one } = await import('@/pages/api/pilots/[id]');
      expect(
        await call(one, 200, { method: 'PUT', query, body: { name: 'After' } }),
      ).toMatchObject({ success: true, pilot: { name: 'After' } });
      expect(await call(one, 200, { method: 'GET', query })).toMatchObject({
        pilot: { name: 'After' },
      });
      await call(one, 200, { method: 'DELETE', query });
      await call(one, 404, { method: 'GET', query });
    } finally {
      resetSQLiteService();
    }
  });
});

it('refuses a pilot a solo workspace took while campaign checks were loading', async () => {
  await jest.isolateModulesAsync(async () => {
    let held = false;
    jest.doMock(WORKSPACE_GUARD, () => ({
      ...jest.requireActual<object>(WORKSPACE_GUARD),
      pilotHeldBySoloWorkspace: () => held,
    }));
    const { getSQLiteService, resetSQLiteService } =
      await import('@/services/persistence/SQLiteService');
    getSQLiteService({ path: ':memory:' });
    try {
      const { default: one } = await import('@/pages/api/pilots/[id]');
      const answer = call(one, 403, {
        method: 'PUT',
        query: { id: 'pilot' },
        body: {
          name: 'After',
          campaign: { campaignId: 'campaign', corrections: 0 },
        },
      });
      held = true;
      await answer;
    } finally {
      resetSQLiteService();
    }
  });
});

it('still works out a force when a pilot request opened the database', async () => {
  await jest.isolateModulesAsync(async () => {
    const { getSQLiteService, resetSQLiteService } =
      await import('@/services/persistence/SQLiteService');
    getSQLiteService({ path: ':memory:' });
    try {
      const { default: pilots } = await import('@/pages/api/pilots');
      await call(pilots, 200, { method: 'GET' });
      const { default: forces } = await import('@/pages/api/forces');
      const created = await call(forces, 201, {
        method: 'POST',
        body: {
          name: 'After the roster',
          forceType: 'lance',
          units: [{ unitId: 'atlas-as7-d' }],
        },
      });
      expect(created).toMatchObject({
        force: {
          stats: { complete: true, missingUnits: [], totalTonnage: 100 },
        },
      });
      await call(pilots, 200, { method: 'GET' });
      expect(await call(forces, 200, { method: 'GET' })).toMatchObject({
        forces: [{ stats: { complete: true, totalTonnage: 100 } }],
      });
    } finally {
      resetSQLiteService();
    }
  });
});

const PLAIN = { error: 'pilot database unavailable' };
const PURCHASE = { success: false, ...PLAIN };

it.each([
  ['list', 'GET', PLAIN, () => import('@/pages/api/pilots')],
  ['pilot', 'GET', PLAIN, () => import('@/pages/api/pilots/[id]')],
  ['roster', 'POST', PLAIN, () => import('@/pages/api/pilots/campaign-roster')],
  [
    'ability',
    'POST',
    PURCHASE,
    () => import('@/pages/api/pilots/[id]/purchase-ability'),
  ],
  [
    'gunnery',
    'POST',
    PURCHASE,
    () => import('@/pages/api/pilots/[id]/improve-gunnery'),
  ],
] as const)(
  'keeps the %s answer when the database cannot be opened',
  async (_, method, answer, load) => {
    await jest.isolateModulesAsync(async () => {
      const { getSQLiteService, resetSQLiteService } =
        await import('@/services/persistence/SQLiteService');
      const { default: handler } = await load();
      const db = getSQLiteService({ path: ':memory:' });
      const open = jest.spyOn(db, 'initialize').mockImplementation(() => {
        throw new Error('pilot database unavailable');
      });
      try {
        expect(
          await call(handler, 500, {
            method,
            query: { id: 'pilot' },
            body: {},
          }),
        ).toEqual(answer);
      } finally {
        open.mockRestore();
        resetSQLiteService();
      }
    });
  },
);
