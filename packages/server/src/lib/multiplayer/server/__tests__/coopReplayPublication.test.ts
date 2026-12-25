/**
 * The server saves a finished co-op mission to the Replay Library, unless the
 * record holds something its players were never shown.
 */
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { coopMissionMatchConfig } from '@/lib/campaign/coop/coopMissionMatchConfig';
import { loadReplayLibraryNdjson } from '@/lib/events/replay/ReplayLibraryLoadPipeline';
import { readReplayIndex } from '@/lib/replay-library/index-reader';
import { resetEncounterRepository } from '@/services/encounter/EncounterRepository';
import {
  getEncounterService,
  resetEncounterService,
} from '@/services/encounter/EncounterService';
import { linkHostedEncounter } from '@/services/encounter/HostedEncounterLink';
import { getSQLiteService } from '@/services/persistence/SQLiteService';
import {
  GameSide,
  type IGameCreatedPayload,
  type IGameEvent,
} from '@/types/gameplay';
import { nowIso } from '@/types/multiplayer/Protocol';
import { deriveState } from '@/utils/gameplay/gameState';

import { getDefaultMatchStore } from '../getDefaultMatchStore';
import { markMatchCompleted } from '../matchCompletion';
import { getMatchHostRegistry } from '../MatchHostRegistry';
import { missionRequest } from './coopMissionCreate.fixture';
import {
  MissionReplySchema,
  openRouteFixture,
  post,
} from './coopMissionCreate.harness';

type Fixture = Awaited<ReturnType<typeof openRouteFixture>>;

const repository = process.cwd();
let fixture: Fixture;
let library: string;

beforeEach(async () => {
  library = await mkdtemp(path.join(tmpdir(), 'coop-replay-'));
  fixture = await openRouteFixture();
});

afterEach(async () => {
  await fixture.close();
  resetEncounterService();
  resetEncounterRepository();
  jest.restoreAllMocks();
  await rm(library, { recursive: true, force: true });
});

/** A mission match linked to its encounter, as the encounter page makes it. */
async function mission() {
  const response = await post(missionRequest(fixture.entry), fixture.host);
  assert.equal(response.status, 201, JSON.stringify(response.body));
  const { matchId } = MissionReplySchema.parse(response.body);
  const service = getEncounterService();
  const { id } = service.createEncounter({ name: 'Raid on Hesperus II' });
  const encounter = service.getEncounter(id!)!;
  const { campaignId, matchId: sessionId } = fixture.entry;
  const link = linkHostedEncounter(
    getSQLiteService().getDatabase(),
    {
      encounterId: encounter.id,
      matchId,
      campaignId,
      sessionId,
      missionId: 'mission-1',
      contractId: null,
      scenarioId: null,
      requestFingerprint: 'from-durable-store',
    },
    { active: true, config: coopMissionMatchConfig(encounter) },
  );
  assert.equal(link.kind, 'created');
  return matchId;
}

/** The players give up, which ends the battle. */
async function finish(matchId: string): Promise<void> {
  const host = getMatchHostRegistry().get(matchId);
  assert.ok(host);
  // Only the library write goes to the temporary folder.
  jest.spyOn(process, 'cwd').mockReturnValue(library);
  jest.replaceProperty(process.env, 'NODE_ENV', 'development');
  await host.handleIntent(
    {
      kind: 'Intent',
      matchId,
      ts: nowIso(),
      playerId: fixture.host.playerId,
      intentId: 'finish',
      intent: { kind: 'Concede', side: GameSide.Player },
    },
    'host-connection',
    fixture.host.playerId,
  );
  expect((await fixture.store.getMatchMeta(matchId)).status).toBe('completed');
}

const unmarked = ({ replaySource: _, ...event }: IGameEvent) => event;

it('lists a finished mission once, under its campaign, with its exact state', async () => {
  const matchId = await mission();
  expect(await readReplayIndex()).toEqual([]);

  await finish(matchId);
  const stored = await fixture.store.getEvents(matchId);
  // Told again that it is over, the server still keeps one entry.
  await markMatchCompleted(fixture.store, matchId, stored);

  const [entry, ...more] = await readReplayIndex();
  expect(more).toEqual([]);
  expect(entry).toMatchObject({
    id: matchId,
    encounterName: 'Raid on Hesperus II',
    campaign: { campaignId: fixture.entry.campaignId },
    winner: GameSide.Opponent,
  });
  // The encounter of a co-op mission stores no force: its units say who fought.
  const { units } = stored[0]!.payload as IGameCreatedPayload;
  const names = (side: GameSide) =>
    units.filter((unit) => unit.side === side).map((unit) => unit.name);
  for (const [side, summary] of [
    [GameSide.Player, 'playerForceSummary'],
    [GameSide.Opponent, 'opponentSummary'],
  ] as const) {
    expect(names(side)).not.toEqual([]);
    expect(entry).toHaveProperty(
      summary,
      expect.stringContaining(names(side)[0]!),
    );
  }
  const raw = await readFile(
    path.join(library, 'simulation-reports', 'encounter', `${matchId}.jsonl`),
    'utf8',
  );
  const loaded = loadReplayLibraryNdjson(raw, matchId);
  if (loaded.kind !== 'loaded') throw new Error('The replay did not load');
  expect(loaded.events).toHaveLength(stored.length);
  expect(deriveState(matchId, loaded.events.map(unmarked))).toEqual(
    deriveState(matchId, stored),
  );
  expect(process.cwd()).not.toBe(repository);
});

it('keeps a mission fought in fog of war out of the library', async () => {
  const matchId = await mission();
  // New ones are refused; an older server stored them.
  const store = getDefaultMatchStore();
  const read = store.getMatchMeta.bind(store);
  jest.spyOn(store, 'getMatchMeta').mockImplementation(async (id) => {
    const meta = await read(id);
    return { ...meta, config: { ...meta.config, fogOfWar: true } };
  });

  await finish(matchId);

  expect(await readReplayIndex()).toEqual([]);
});
