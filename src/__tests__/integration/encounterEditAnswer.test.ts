/**
 * One encounter change through the store, the real API handlers and a real
 * database: the page must hold what a freshly loaded list holds.
 */
import { resetEncounterRepository } from '@/services/encounter/EncounterRepository';
import {
  getEncounterService,
  resetEncounterService,
} from '@/services/encounter/EncounterService';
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
import { VictoryConditionType } from '@/types/encounter';
import { ForceType } from '@/types/force';

import { appFetch, cutNextChange } from './storeApi.test-helpers';

let lists: number;

const countingFetch: typeof appFetch = (url, init) => {
  if (url === '/api/encounters' && !init) lists++;
  return appFetch(url, init);
};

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
  global.fetch = countingFetch as typeof fetch;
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

describe('a change whose answer is lost', () => {
  const stored = () => getEncounterService().getAllEncounters();
  const CHANGES: readonly [string, () => Promise<unknown>][] = [
    ['player force', () => store().setPlayerForce(id, force)],
    ['opponent force', () => store().setOpponentForce(id, force)],
    ['cleared opponent force', () => store().clearOpponentForce(id)],
    ['delete', () => store().deleteEncounter(id)],
  ];

  async function expectStoreIsFresh(): Promise<void> {
    const { encounters, rawForceIds } = store();
    await store().loadEncounters();
    expect(encounters).toEqual(store().encounters);
    expect(rawForceIds).toEqual(store().rawForceIds);
  }

  it.each(CHANGES)(
    '%s: stored, so it is shown and not sent again',
    async (_n, change) => {
      const { changes } = cutNextChange(true);
      const before = stored();
      const result = await change();

      expect(stored()).not.toEqual(before);
      expect(result).toBeTruthy();
      expect(changes).toHaveLength(1);
      expect(store()).toMatchObject({ error: null, isLoading: false });
      await expectStoreIsFresh();
    },
  );

  it.each(CHANGES)(
    '%s: never arrived, so it can be made again',
    async (_n, change) => {
      const { changes } = cutNextChange(false);
      const before = stored();

      expect(await change()).toBeFalsy();
      expect(stored()).toEqual(before);
      expect(store().error).toMatch(/lost before the change was stored/);

      expect(await change()).toBeTruthy();
      expect(changes).toHaveLength(2);
      await expectStoreIsFresh();
    },
  );
});
