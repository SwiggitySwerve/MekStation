/**
 * One encounter change through the store, the real API handlers and a real
 * database: the page must hold what a freshly loaded list holds.
 */
import type { NextApiHandler, NextApiRequest, NextApiResponse } from 'next';

import encounterHandler from '@/pages/api/encounters/[id]';
import opponentHandler from '@/pages/api/encounters/[id]/opponent-force';
import playerHandler from '@/pages/api/encounters/[id]/player-force';
import templateHandler from '@/pages/api/encounters/[id]/template';
import encountersHandler from '@/pages/api/encounters/index';
import { resetEncounterRepository } from '@/services/encounter/EncounterRepository';
import { resetEncounterService } from '@/services/encounter/EncounterService';
import {
  getForceRepository,
  resetForceRepository,
} from '@/services/forces/ForceRepository';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import { useEncounterStore } from '@/stores/useEncounterStore';
import { sendEncounterEditsOnLeave } from '@/stores/useEncounterStore.apiActions';
import { ScenarioTemplateType, VictoryConditionType } from '@/types/encounter';
import { ForceType } from '@/types/force';

const ROUTES: readonly [RegExp, NextApiHandler][] = [
  [/^\/api\/encounters$/, encountersHandler],
  [/^\/api\/encounters\/([^/]+)\/player-force$/, playerHandler],
  [/^\/api\/encounters\/([^/]+)\/opponent-force$/, opponentHandler],
  [/^\/api\/encounters\/([^/]+)\/template$/, templateHandler],
  [/^\/api\/encounters\/([^/]+)$/, encounterHandler],
];
let lists: number;

async function appFetch(url: string, init?: RequestInit): Promise<Response> {
  const [pattern, handler] = ROUTES.find(([route]) => route.test(url))!;
  let status = 200;
  let payload = '';
  const res = {
    status: (code: number) => ((status = code), res),
    json: (body: unknown) => ((payload = JSON.stringify(body)), res),
    setHeader: () => res,
  };
  if (url === '/api/encounters' && !init) lists++;
  await handler(
    {
      method: init?.method ?? 'GET',
      query: { id: pattern.exec(url)?.[1] },
      headers: Object.fromEntries(new Headers(init?.headers)),
      body: init?.body ? JSON.parse(String(init.body)) : undefined,
    } as unknown as NextApiRequest,
    res as unknown as NextApiResponse,
  );
  return {
    ok: status < 300,
    status,
    json: async () => JSON.parse(payload),
  } as Response;
}

const store = () => useEncounterStore.getState();
const newForce = (name: string): string =>
  getForceRepository().createForce({ name, forceType: ForceType.Lance }).id!;

let id: string;
let force: string;
let now = Date.parse('2026-01-01T00:00:00Z');

function resetServices(): void {
  resetEncounterService();
  resetEncounterRepository();
  resetForceRepository();
  resetSQLiteService();
}

beforeEach(async () => {
  // Every write gets its own time, as the list is ordered by it.
  jest
    .spyOn(Date.prototype, 'toISOString')
    .mockImplementation(function (this: Date) {
      return `2026-01-01T00:00:00.${String(now++ % 1000).padStart(3, '0')}Z`;
    });
  resetServices();
  getSQLiteService({ path: ':memory:' }).initialize();
  global.fetch = appFetch as typeof fetch;
  id = (await store().createEncounter({ name: 'First' }))!;
  await store().createEncounter({ name: 'Second' });
  force = newForce('Lance');
  await store().setOpponentForce(id, newForce('Enemy'));
  await store().createEncounter({ name: 'Third' });
  lists = 0;
});

afterEach(() => {
  jest.restoreAllMocks();
  resetServices();
});

it.each([
  [
    'turn limit',
    () =>
      store().updateEncounter(id, {
        victoryConditions: [
          { type: VictoryConditionType.TurnLimit, turnLimit: 15 },
        ],
      }),
  ],
  ['player force', () => store().setPlayerForce(id, force)],
  ['opponent force', () => store().setOpponentForce(id, force)],
  ['cleared opponent force', () => store().clearOpponentForce(id)],
  ['cleared player force', () => store().clearPlayerForce(id)],
  ['template', () => store().applyTemplate(id, ScenarioTemplateType.Duel)],
])(
  'holds what a fresh list holds after a new %s, without loading it',
  async (_name, change) => {
    expect(await change()).toBe(true);
    expect(lists).toBe(0);
    const { encounters, rawForceIds } = store();
    expect(encounters.map((e) => e.name)).toEqual(['First', 'Third', 'Second']);
    await store().loadEncounters();
    expect(encounters).toEqual(store().encounters);
    expect(rawForceIds).toEqual(store().rawForceIds);
  },
);

it('still marks a force that is gone after another setting changed', async () => {
  const gone = store().rawForceIds[id].opponentForceId!;
  getSQLiteService()
    .getDatabase()
    .prepare('DELETE FROM forces WHERE id = ?')
    .run(gone);
  await store().updateEncounter(id, { name: 'First' });
  expect(store().getEncounter(id)?.opponentForce).toBeNull();
  expect(store().rawForceIds[id].opponentForceId).toBe(gone);
});

it('keeps what a page sent last when an earlier save arrives after it', async () => {
  const limit = (turnLimit: number) => ({
    victoryConditions: [{ type: VictoryConditionType.TurnLimit, turnLimit }],
  });
  let arrive = (): void => undefined;
  const onItsWay = new Promise<void>((resolve) => (arrive = resolve));
  global.fetch = (async (url: string, init?: RequestInit) => {
    if (!init?.keepalive) await onItsWay;
    return appFetch(url, init);
  }) as typeof fetch;

  const save = store().updateEncounter(id, {
    ...limit(1),
    optionalRules: ['hidden_units'],
  });
  sendEncounterEditsOnLeave(id, limit(15));
  arrive();
  await save;

  expect(store().getEncounter(id)).toMatchObject({
    ...limit(15),
    optionalRules: ['hidden_units'],
  });
  await store().updateEncounter(id, limit(20));
  expect(store().getEncounter(id)).toMatchObject(limit(20));
});
