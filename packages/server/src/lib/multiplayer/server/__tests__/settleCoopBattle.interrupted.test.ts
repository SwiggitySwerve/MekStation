/**
 * @jest-environment node
 *
 * A server that stops while it settles a co-op battle leaves an ordinary
 * running battle, and settling it again ends it exactly the same way.
 */
import assert from 'node:assert/strict';

import type { IGameEvent } from '@/types/gameplay';

import { REPLAY_FIDELITY_READER_MAX_VERSION } from '@/types/gameplay/ReplayFidelityVersion';
import { canAdvancePhase } from '@/utils/gameplay/gameSessionCore';
import { logger } from '@/utils/logger';

import { getCampaignHostRegistry } from '../CampaignHostRegistry';
import { getMatchHostRegistry, IDLE_BATTLE_MS } from '../MatchHostRegistry';
import { decideCommandBatch } from '../ServerMatchHostDecision';
import { MockWireSocket } from './campaignGrantChannel.test-helpers';
import { openRouteFixture } from './coopMissionCreate.harness';
import {
  askToSettle,
  campaignBody,
  facts,
  type Fixture,
  launch,
  listedBattle,
  restart,
  settle,
} from './settleCoopBattle.harness';

jest.setTimeout(120_000);

let fixture: Fixture;

beforeEach(async () => {
  fixture = await openRouteFixture();
  jest.spyOn(logger, 'error').mockImplementation(() => undefined);
});

afterEach(async () => {
  await fixture.close();
  jest.restoreAllMocks();
});

/** Fights the whole battle and saves nothing of it. */
async function rehearse(matchId: string): Promise<readonly IGameEvent[]> {
  const { store } = fixture;
  const events: IGameEvent[] = [];
  const append = jest
    .spyOn(store, 'appendCommandBatch')
    .mockImplementation(async (_, batch) => {
      events.push(...batch.events);
      return { kind: 'committed', receipt: {} as never };
    });
  await settle(fixture, matchId);
  append.mockRestore();
  return events;
}

/** Saves this many pieces, then fails as a stopped server would. */
function stopAfter(pieces: number): void {
  const { store } = fixture;
  const append = store.appendCommandBatch;
  let saved = 0;
  jest
    .spyOn(store, 'appendCommandBatch')
    .mockImplementation(async (id, batch) => {
      if (saved === pieces) throw new Error('the server stopped');
      saved += 1;
      return append(id, batch);
    });
}

it.each([
  ['fighting', 0, 'open'],
  ['saving', 4, 'interrupted'],
] as const)(
  'ends the same way after a stop while %s',
  async (_, pieces, state) => {
    const matchId = await launch(fixture);
    const opening = await fixture.store.getEvents(matchId);
    const whole = await rehearse(matchId);
    expect(await fixture.store.getEvents(matchId)).toEqual(opening);

    stopAfter(pieces);
    await settle(fixture, matchId);
    jest.mocked(fixture.store.appendCommandBatch).mockRestore();
    expect((await listedBattle(fixture))?.settlement).toMatchObject({
      state: 'failed',
    });
    await restart(fixture);
    expect(await listedBattle(fixture)).toMatchObject({
      state: 'fighting',
      settlement: { state },
    });
    // It is an ordinary running battle: whoever opens it can play on.
    expect(await getMatchHostRegistry().getOrCreate(matchId)).not.toBeNull();

    await settle(fixture, matchId);
    expect(facts(await fixture.store.getEvents(matchId))).toEqual(
      facts([...opening, ...whole]),
    );
    expect(fixture.store.checkMatchRecord(matchId).kind).toBe('intact');
    expect(campaignBody(fixture).processedBattleIds).toEqual([matchId]);
  },
);

it('is closed and counted at the next start after a stop while closing', async () => {
  const matchId = await launch(fixture);
  const close = jest
    .spyOn(fixture.store, 'closeMatch')
    .mockRejectedValueOnce(new Error('the server stopped'));
  await settle(fixture, matchId);
  close.mockRestore();
  expect(campaignBody(fixture).processedBattleIds ?? []).toEqual([]);
  await restart(fixture);
  expect((await fixture.store.getMatchMeta(matchId)).status).toBe('completed');
  expect(campaignBody(fixture).processedBattleIds).toEqual([matchId]);
  expect(await listedBattle(fixture)).toBeUndefined();
});

/** Both players open the battle; the computer then moves if it is its turn. */
async function openBattle(matchId: string): Promise<void> {
  const { entry, host, guest } = fixture;
  const campaign = await getCampaignHostRegistry().getOrCreate(entry.matchId);
  campaign?.syncSession.noteGmConnected();
  const battle = await getMatchHostRegistry().getOrCreate(matchId);
  assert.ok(battle);
  for (const { playerId } of [host, guest]) {
    const socket = new MockWireSocket();
    await battle.admitSocket(socket, playerId);
    await battle.handleSessionJoin(
      socket,
      playerId,
      undefined,
      undefined,
      undefined,
      REPLAY_FIDELITY_READER_MAX_VERSION,
    );
  }
  await battle.whenIdle();
}

it('can still be settled after the computer moved in the opened battle', async () => {
  const { store } = fixture;
  const matchId = await launch(fixture);
  const lastActor = async () =>
    (await store.getLastCommandReceipt(matchId))?.actorId;
  // Whose turn it is after a piece depends on the dice.
  for (
    let pieces = 0;
    pieces < 20 && (await lastActor()) !== 'server:coop-opponent';
    pieces += 1
  ) {
    stopAfter(1);
    await settle(fixture, matchId);
    jest.mocked(store.appendCommandBatch).mockRestore();
    await restart(fixture);
    await openBattle(matchId);
  }
  expect(await lastActor()).toBe('server:coop-opponent');

  expect((await listedBattle(fixture))?.settlement).toEqual({
    state: 'interrupted',
  });
  await settle(fixture, matchId);
  expect(store.checkMatchRecord(matchId).kind).toBe('intact');
  expect(campaignBody(fixture).processedBattleIds).toEqual([matchId]);
});

it('is refused once somebody has played on', async () => {
  const { store, host } = fixture;
  const matchId = await launch(fixture);
  const stopAndReopen = async (pieces: number) => {
    stopAfter(pieces);
    await settle(fixture, matchId);
    jest.mocked(store.appendCommandBatch).mockRestore();
    await restart(fixture);
    const battle = await getMatchHostRegistry().getOrCreate(matchId);
    assert.ok(battle);
    return battle;
  };
  let running = await stopAndReopen(4);
  // Whether somebody still has to act after a piece depends on the dice.
  for (
    let more = 0;
    more < 20 && !canAdvancePhase(running.getSessionForTests());
    more += 1
  )
    running = await stopAndReopen(1);
  const session = running.getSessionForTests();
  const { events, postStateDigest } = decideCommandBatch(
    { getSession: () => session },
    (battle) => battle.advancePhase(),
    { randomSeed: 1, diceSeed: 1, playerUnits: [], opponentUnits: [] },
  );
  const played = await store.appendCommandBatch(matchId, {
    commandId: 'played',
    actorId: host.playerId,
    expectedRevision: events[0].sequence,
    events,
    expectedPostStateDigest: postStateDigest,
  });
  assert.equal(played.kind, 'committed');

  expect((await listedBattle(fixture))?.settlement).toBeUndefined();
  const before = await store.getEvents(matchId);
  const answer = await askToSettle(matchId, host);
  expect(answer).toEqual({
    status: 409,
    body: { error: expect.stringContaining('played to its end') },
  });
  expect(running.isClosed()).toBe(false);
  expect(await store.getEvents(matchId)).toEqual(before);
});

it('is not taken for settling when the server fails to read it back', async () => {
  const { store, host } = fixture;
  const matchId = await launch(fixture);
  const registry = getMatchHostRegistry();
  const later = Date.now() + IDLE_BATTLE_MS;
  const clock = jest.spyOn(Date, 'now').mockReturnValue(later);
  await registry.releaseIdle();
  clock.mockRestore();
  expect(registry.get(matchId)).toBeNull();

  jest.spyOn(store, 'getEvents').mockRejectedValueOnce(new Error('disk busy'));
  expect(await askToSettle(matchId, host)).toEqual({
    status: 500,
    body: { error: 'The server could not settle this battle.' },
  });
  expect(registry.isSettling(matchId)).toBe(false);
  expect((await listedBattle(fixture))?.settlement).toEqual({ state: 'open' });

  await settle(fixture, matchId);
  expect(store.checkMatchRecord(matchId).kind).toBe('intact');
  expect(campaignBody(fixture).processedBattleIds).toEqual([matchId]);
});
