/**
 * @jest-environment node
 *
 * Settling a co-op battle checks its recorded opening in full once. A battle
 * that differs from its opening is not settled, and one that is not what its
 * log says is never replaced by what the log says.
 */
import assert from 'node:assert/strict';

import type { IGameSession } from '@/types/gameplay/GameSessionInterfaces';

import { liveGameCreatedSchema } from '@/lib/events/replay/CombatLifecycleBaselineSchemaPack';
import { viewSession } from '@/utils/gameplay/gameSessionEvents';
import { stampFoldRevision } from '@/utils/gameplay/gameState/foldRevision';
import { logger } from '@/utils/logger';

import { getMatchHostRegistry } from '../MatchHostRegistry';
import { openRouteFixture } from './coopMissionCreate.harness';
import {
  campaignBody,
  type Fixture,
  launch,
  listedBattle,
  settle,
} from './settleCoopBattle.harness';

jest.setTimeout(120_000);

let fixture: Fixture;

beforeEach(async () => {
  fixture = await openRouteFixture();
});

afterEach(async () => {
  await fixture.close();
  jest.restoreAllMocks();
});

it('checks the whole opening once, however many activations it fights', async () => {
  const { store } = fixture;
  const matchId = await launch(fixture);
  const check = jest.spyOn(liveGameCreatedSchema, 'parse');
  const append = store.appendCommandBatch;
  let whileFighting: number | undefined;
  jest
    .spyOn(store, 'appendCommandBatch')
    .mockImplementation(async (id, batch) => {
      whileFighting ??= check.mock.calls.length;
      return append(id, batch);
    });
  await settle(fixture, matchId);
  expect((await store.getMatchMeta(matchId)).status).toBe('completed');
  expect(whileFighting).toBe(1);
});

it.each<[string, (session: IGameSession) => void]>([
  [
    'an opening nothing can read',
    ({ events: [created] }) => {
      assert.ok(created);
      Object.assign(created.payload, { units: 'none' });
    },
  ],
  [
    'an opening with another turn limit',
    ({ events: [created] }) => {
      assert.ok(created && 'config' in created.payload);
      Object.assign(created.payload.config, { turnLimit: 1 });
    },
  ],
  [
    'settings other than its opening',
    ({ config }) => {
      Object.assign(config, { turnLimit: 1 });
    },
  ],
  [
    'units other than its opening',
    ({ units: [unit] }) => {
      assert.ok(unit);
      Object.assign(unit, { gunnery: 0 });
    },
  ],
])('does not settle a battle with %s', async (_, change) => {
  const { store } = fixture;
  jest.spyOn(logger, 'error').mockImplementation(() => undefined);
  const matchId = await launch(fixture);
  const before = await store.getEvents(matchId);
  const host = getMatchHostRegistry().get(matchId);
  assert.ok(host);
  change(host.getSessionForTests());
  await settle(fixture, matchId);
  expect((await listedBattle(fixture))?.settlement).toMatchObject({
    state: 'failed',
  });
  expect(await store.getEvents(matchId)).toEqual(before);
  expect(campaignBody(fixture).processedBattleIds ?? []).toEqual([]);
});

/** The launched battle is handed over to the settlement as `change` makes it. */
async function handedOver(
  change: (session: IGameSession) => IGameSession,
): Promise<string> {
  const matchId = await launch(fixture);
  const host = getMatchHostRegistry().get(matchId);
  assert.ok(host);
  const handOver = host.handOver;
  jest.spyOn(host, 'handOver').mockImplementation(async (refusal) => {
    const battle = await handOver(refusal);
    return { ...battle, session: change(battle.session) };
  });
  return matchId;
}

it("does not settle one side's view of a battle", async () => {
  const { store } = fixture;
  jest.spyOn(logger, 'error').mockImplementation(() => undefined);
  const matchId = await handedOver((session) =>
    viewSession(session, { ...session.currentState }),
  );
  const before = await store.getEvents(matchId);
  await settle(fixture, matchId);
  expect((await listedBattle(fixture))?.settlement).toMatchObject({
    state: 'failed',
  });
  expect(await store.getEvents(matchId)).toEqual(before);
});

it('fights on from the state it was handed, not from another its log gives', async () => {
  const { store } = fixture;
  const matchId = await handedOver((session) => {
    const currentState = { ...session.currentState, turn: 19 };
    stampFoldRevision(currentState, session.events);
    return { ...session, currentState };
  });
  const { length } = await store.getEvents(matchId);
  await settle(fixture, matchId);
  expect((await store.getEvents(matchId))[length]?.turn).toBe(19);
});
