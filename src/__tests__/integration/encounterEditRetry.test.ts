/**
 * A change of an encounter that is sent again: real store, route and database.
 *
 * @jest-environment node
 */
import type { NextApiRequest, NextApiResponse } from 'next';

import { createMocks } from 'node-mocks-http';

import createHandler from '@/pages/api/encounters';
import encounterHandler from '@/pages/api/encounters/[id]';
import { resetEncounterRepository } from '@/services/encounter/EncounterRepository';
import { resetEncounterService } from '@/services/encounter/EncounterService';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import { useEncounterStore } from '@/stores/useEncounterStore';

async function route(url: string, init: RequestInit = {}): Promise<Response> {
  const id = /^\/api\/encounters\/([^/?]+)/.exec(url)?.[1];
  const { req, res } = createMocks<NextApiRequest, NextApiResponse>({
    method: (init.method ?? 'GET') as 'GET' | 'POST' | 'PATCH',
    query: id ? { id } : {},
    headers: Object.fromEntries(
      Object.entries(init.headers ?? {}).map(([name, value]) => [
        name.toLowerCase(),
        value as string,
      ]),
    ),
    body: init.body ? JSON.parse(String(init.body)) : undefined,
  });
  await (id ? encounterHandler : createHandler)(req, res);
  const status = res._getStatusCode();
  return {
    ok: status < 300,
    status,
    json: async () => res._getJSONData(),
  } as Response;
}

beforeAll(() => {
  resetSQLiteService();
  resetEncounterService();
  resetEncounterRepository();
  getSQLiteService({ path: ':memory:' }).initialize();
});

afterAll(() => {
  jest.useRealTimers();
  resetSQLiteService();
});

it.each(['the request', 'the answer'])(
  'keeps the newer change when %s of an older one is lost',
  async (lost) => {
    const { id } = (await (
      await route('/api/encounters', {
        method: 'POST',
        body: JSON.stringify({ name: 'Start' }),
      })
    ).json()) as { id: string };
    let losing = true;
    global.fetch = (async (url: string, init?: RequestInit) => {
      if (losing && String(init?.body).includes('Older')) {
        losing = false;
        if (lost === 'the answer') await route(url, init);
        throw new TypeError('Failed to fetch');
      }
      return route(url, init);
    }) as typeof fetch;
    jest.useFakeTimers();

    const { updateEncounter } = useEncounterStore.getState();
    const saving = Promise.all([
      updateEncounter(id, { name: 'Older' }),
      updateEncounter(id, { name: 'Newer' }),
    ]);
    await jest.advanceTimersByTimeAsync(5000);

    expect(await saving).toEqual([true, true]);
    const stored = (await (await route(`/api/encounters/${id}`)).json()) as {
      encounter: { name: string };
    };
    expect(stored.encounter.name).toBe('Newer');
    expect(useEncounterStore.getState().getEncounter(id)?.name).toBe('Newer');
  },
);
