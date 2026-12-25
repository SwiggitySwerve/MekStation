/**
 * @jest-environment node
 *
 * Settling a co-op mission without playing it: the server fights the battle,
 * and it counts, replays and can be corrected like a played one.
 */
import type { NextApiRequest, NextApiResponse } from 'next';

import { createMocks } from 'node-mocks-http';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import type { ICorrectableBattlesResponse } from '@/types/campaign/BattleCorrection';

import { coopMissionMatchConfig } from '@/lib/campaign/coop/coopMissionMatchConfig';
import { loadReplayLibraryNdjson } from '@/lib/events/replay/ReplayLibraryLoadPipeline';
import { readReplayIndex } from '@/lib/replay-library/index-reader';
import correctionHandler from '@/pages/api/campaigns/[id]/battle-corrections';
import { resetEncounterRepository } from '@/services/encounter/EncounterRepository';
import {
  getEncounterService,
  resetEncounterService,
} from '@/services/encounter/EncounterService';
import { linkHostedEncounter } from '@/services/encounter/HostedEncounterLink';
import { getSQLiteService } from '@/services/persistence/SQLiteService';
import { GameSide } from '@/types/gameplay';
import { deriveState } from '@/utils/gameplay/gameState';
import { logger } from '@/utils/logger';

import { bindMultiplayerSocketConnection } from '../bindMultiplayerSocketConnection';
import { readCoopMissionOutcome } from '../coopMissionOutcome';
import { getMatchHostRegistry } from '../MatchHostRegistry';
import { retryMatchReplay } from '../publishMatchReplay';
import { openRouteFixture } from './coopMissionCreate.harness';
import {
  askToSettle,
  campaignBody,
  type Fixture,
  launch,
  listedBattle,
  restart,
  settle,
} from './settleCoopBattle.harness';

jest.setTimeout(120_000);

let fixture: Fixture;
let library: string;
let errors: jest.SpyInstance;

beforeEach(async () => {
  library = await mkdtemp(path.join(tmpdir(), 'coop-settle-'));
  fixture = await openRouteFixture();
  errors = jest.spyOn(logger, 'error');
});

afterEach(async () => {
  await fixture.close();
  resetEncounterService();
  resetEncounterRepository();
  jest.restoreAllMocks();
  await rm(library, { recursive: true, force: true });
});

async function corrections(method: 'GET' | 'POST', sent?: object) {
  const { req, res } = createMocks<NextApiRequest, NextApiResponse>({
    method,
    query: { id: fixture.entry.campaignId },
    headers: { authorization: `Bearer ${fixture.host.wireToken}` },
  });
  req.body = sent;
  await correctionHandler(req, res);
  return { status: res.statusCode, body: res._getJSONData() as unknown };
}

/** The launch links its encounter before it asks to settle. */
function link(matchId: string): void {
  const service = getEncounterService();
  const { id } = service.createEncounter({ name: 'Raid' });
  const encounter = service.getEncounter(id!)!;
  const linked = linkHostedEncounter(
    getSQLiteService().getDatabase(),
    {
      encounterId: encounter.id,
      matchId,
      campaignId: fixture.entry.campaignId,
      sessionId: fixture.entry.matchId,
      missionId: 'mission-1',
      contractId: null,
      scenarioId: null,
      requestFingerprint: 'from-durable-store',
    },
    { active: true, config: coopMissionMatchConfig(encounter) },
  );
  assert.equal(linked.kind, 'created');
}

it('counts once, survives a restart, replays exactly and can be corrected', async () => {
  const matchId = await launch(fixture);
  link(matchId);
  await settle(fixture, matchId);
  const counted = campaignBody(fixture);
  expect(counted.processedBattleIds).toEqual([matchId]);
  const events = await fixture.store.getEvents(matchId);
  const meta = await fixture.store.getMatchMeta(matchId);
  expect(meta.status).toBe('completed');
  expect(fixture.store.checkMatchRecord(matchId).kind).toBe('intact');
  expect(await listedBattle(fixture)).toBeUndefined();

  await settle(fixture, matchId);
  await restart(fixture);
  await settle(fixture, matchId);
  expect(getMatchHostRegistry().get(matchId)).toBeNull();
  expect(campaignBody(fixture)).toEqual(counted);
  expect(await fixture.store.getEvents(matchId)).toEqual(events);

  // Tests write no replays of their own accord.
  const cwd = jest.spyOn(process, 'cwd').mockReturnValue(library);
  const env = jest.replaceProperty(process.env, 'NODE_ENV', 'development');
  await retryMatchReplay(fixture.store, matchId);
  env.restore();
  expect(await readReplayIndex()).toHaveLength(1);
  const text = await readFile(
    path.join(library, 'simulation-reports', 'encounter', `${matchId}.jsonl`),
    'utf8',
  );
  cwd.mockRestore();
  const loaded = loadReplayLibraryNdjson(text, matchId);
  assert.ok(loaded.kind === 'loaded');
  expect(
    deriveState(
      matchId,
      loaded.events.map(({ replaySource: _, ...event }) => event),
    ),
  ).toEqual(deriveState(matchId, events));

  const outcome = await readCoopMissionOutcome(fixture.store, meta);
  const listed = (await corrections('GET')).body as ICorrectableBattlesResponse;
  expect(listed.battles).toHaveLength(1);
  const winner =
    outcome?.report.winner === GameSide.Player
      ? GameSide.Opponent
      : GameSide.Player;
  const answer = await corrections('POST', {
    matchId,
    baseVersion: listed.version,
    correction: { winner },
    reason: 'We agreed on it.',
  });
  expect(answer.status).toBe(200);
  expect(campaignBody(fixture).processedBattleIds).toEqual([matchId]);
  expect(campaignBody(fixture).recentlyAppliedOutcomes?.[0].report.winner).toBe(
    winner,
  );
  expect(errors).not.toHaveBeenCalled();
});

it.each([
  ['base to take', { kind: 'base', attacker: 'player' }],
  ['breakthrough', { kind: 'breakthrough', attacker: 'opponent' }],
] as const)(
  'fights and counts a %s with hidden information like any other',
  async (_name, mission) => {
    const matchId = await launch(fixture, {
      fogOfWar: true,
      fogDetail: 'contact',
      mission,
    });
    await settle(fixture, matchId);
    const meta = await fixture.store.getMatchMeta(matchId);
    expect(meta.status).toBe('completed');
    expect(fixture.store.checkMatchRecord(matchId).kind).toBe('intact');
    const [counted, ...more] =
      campaignBody(fixture).recentlyAppliedOutcomes ?? [];
    expect(more).toEqual([]);
    expect(counted?.matchId).toBe(matchId);
    // The campaign learns of every unit, and of each enemy design's price.
    const enemies = (meta.unitBootstrap ?? []).filter(
      ({ side }) => side === 'opponent',
    );
    expect(counted?.unitDeltas.map(({ unitId }) => unitId).sort()).toEqual(
      (meta.unitBootstrap ?? []).map(({ unitId }) => unitId).sort(),
    );
    expect(Object.keys(counted?.opponentNewPrices ?? {}).sort()).toEqual(
      Array.from(new Set(enemies.map(({ unitRef }) => unitRef))).sort(),
    );
  },
);

it('counts a battle that reaches the turn limit', async () => {
  const matchId = await launch(fixture, { turnLimit: 1 });
  await settle(fixture, matchId);
  const outcome = await readCoopMissionOutcome(
    fixture.store,
    await fixture.store.getMatchMeta(matchId),
  );
  expect(outcome?.report.reason).toBe('turn_limit');
  expect(campaignBody(fixture).processedBattleIds).toEqual([matchId]);
});

it('lets nobody in and starts no second match while it runs', async () => {
  const { store, host, guest } = fixture;
  const matchId = await launch(fixture);
  expect((await listedBattle(fixture))?.settlement).toEqual({ state: 'open' });
  expect((await askToSettle(matchId, guest)).status).toBe(404);

  const append = store.appendCommandBatch;
  let goOn = (): void => undefined;
  const held = new Promise<void>((resolve) => (goOn = resolve));
  let saving = (): void => undefined;
  const halfway = new Promise<void>((resolve) => (saving = resolve));
  let pieces = 0;
  jest
    .spyOn(store, 'appendCommandBatch')
    .mockImplementation(async (id, batch) => {
      pieces += 1;
      if (pieces === 3) {
        saving();
        await held;
      }
      return append(id, batch);
    });
  // Two presses, as from two tabs: both are told that it is under way.
  const presses = await Promise.all([
    askToSettle(matchId, host),
    askToSettle(matchId, host),
  ]);
  expect(presses.map(({ status }) => status)).toEqual([202, 202]);
  expect((await listedBattle(fixture))?.settlement).toMatchObject({
    state: 'running',
    step: 'fighting',
    turnLimit: 20,
  });
  await halfway;

  expect((await listedBattle(fixture))?.settlement).toMatchObject({
    state: 'running',
    step: 'saving',
  });
  const sent: { kind: string; code?: string }[] = [];
  const socket = {
    readyState: 1,
    send: (frame: string) => sent.push(JSON.parse(frame)),
    close: jest.fn(),
    on: jest.fn(),
    off: jest.fn(),
  };
  const bound = await bindMultiplayerSocketConnection({
    socket: socket as never,
    matchId,
    verifiedPlayerId: guest.playerId,
    registry: getMatchHostRegistry(),
  });
  expect(bound).toBeNull();
  expect(sent.map(({ kind, code }) => [kind, code])).toEqual([
    ['Error', 'MATCH_SETTLING'],
    ['Close', 'MATCH_SETTLING'],
  ]);
  const { matches } = fixture.census();
  expect(await launch(fixture)).toBe(matchId);
  expect(fixture.census().matches).toBe(matches);
  expect(getMatchHostRegistry().get(matchId)?.isClosed()).toBe(true);
  await expect(getMatchHostRegistry().closeMatch(matchId)).rejects.toThrow(
    'settling',
  );

  goOn();
  while (getMatchHostRegistry().isSettling(matchId))
    await new Promise((resolve) => setTimeout(resolve, 20));
  expect(campaignBody(fixture).processedBattleIds).toEqual([matchId]);
  // A launch asked for before the campaign counted it finds the same battle.
  expect(await launch(fixture)).toBe(matchId);
  expect(fixture.census().matches).toBe(matches);
});
