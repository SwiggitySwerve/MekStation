/** @jest-environment node */
import type { NextApiRequest, NextApiResponse } from 'next';

import { createMocks } from 'node-mocks-http';

// Use eager imports as in the packaged server. It requests the catalog as
// soon as it goes quiet, even if nobody opens a saved game or a force.
jest.mock('@/services/forces/ForceRepository.helpers.server', () => {
  throw new Error('Catalog loaded the force repository');
});
jest.mock('@/services/persistence/SQLiteService', () => {
  throw new Error('Catalog loaded SQLite');
});

it('loads the read-only catalog routes without the database stack', async () => {
  await jest.isolateModulesAsync(async () => {
    const routes = await Promise.all([
      import('@/pages/api/catalog'),
      import('@/pages/api/units'),
      import('@/pages/api/equipment'),
      import('@/pages/api/equipment/catalog'),
      import('@/pages/api/chassis'),
    ]);
    for (const { default: handler } of routes) {
      const { req, res } = createMocks<NextApiRequest, NextApiResponse>({
        method: 'POST',
      });
      await handler(req, res);
      expect(res._getStatusCode()).toBe(405);
    }
  });
});

afterEach(() => {
  jest.dontMock('@/services/units/NodeCanonicalUnitService');
});

it('reads the equipment count flag without loading the unit service', async () => {
  await jest.isolateModulesAsync(async () => {
    jest.doMock('@/services/units/NodeCanonicalUnitService', () => {
      throw new Error('Equipment catalog loaded the unit service');
    });
    const { default: handler } = await import('@/pages/api/equipment/catalog');
    const { req, res } = createMocks<NextApiRequest, NextApiResponse>({
      method: 'GET',
      query: { countOnly: 'invalid' },
    });
    await handler(req, res);
    expect(res._getStatusCode()).toBe(400);
  });
});
