/**
 * @jest-environment node
 */
import type { NextApiRequest, NextApiResponse } from 'next';

import { createMocks, type RequestMethod } from 'node-mocks-http';

import handler from '@/pages/api/campaigns/[id]/battle-value';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';

beforeAll(() => {
  resetSQLiteService();
  getSQLiteService({ path: ':memory:' }).initialize();
});
afterAll(resetSQLiteService);

function ask(body: object, method: RequestMethod = 'POST') {
  const { req, res } = createMocks<NextApiRequest, NextApiResponse>({
    method,
    query: { id: 'campaign-1' },
    body,
  });
  handler(req, res);
  return {
    status: res._getStatusCode(),
    body: res._getJSONData() as { battleValues: number[] },
  };
}

const unit = (unitRef: string, rosterUnitId: string) => ({
  unitRef,
  rosterUnitId,
});

it('measures each list of units on its own', () => {
  const marauder = unit('marauder-mad-3r', 'u1');
  const { status, body } = ask({
    groups: [[marauder], [marauder, unit('locust-lct-1v', 'u2')], []],
  });
  expect(status).toBe(200);
  const [one, two, none] = body.battleValues;
  // Master Unit List: 1,363 and 432.
  expect([one, two - one, none]).toEqual([1363, 432, 0]);
});

it('refuses a unit nobody knows, a request without units and a read', () => {
  expect(ask({ groups: [[unit('no-such-unit', 'u1')]] }).status).toBe(500);
  expect(ask({ units: [] }).status).toBe(400);
  expect(ask({}, 'GET').status).toBe(405);
});
