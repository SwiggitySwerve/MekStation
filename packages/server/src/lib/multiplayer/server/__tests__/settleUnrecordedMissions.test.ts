/**
 * A server that stopped between the end of a co-op battle and its record on
 * the campaign puts it there at the next start, with nobody connected: a real
 * campaign, a real mission match and both databases.
 */
import type { NextApiRequest, NextApiResponse } from 'next';

import { createMocks } from 'node-mocks-http';
import assert from 'node:assert/strict';

import type { SerializedCampaignBody } from '@/types/campaign/SerializedCampaign';

import { readDurableCampaignArtifactUse } from '@/lib/interventions/GmCampaignArtifactUseDurable';
import campaignRoute from '@/pages/api/campaigns/[id]';
import {
  deleteCampaign,
  readCampaign,
} from '@/services/campaignPersistence/CampaignPersistenceService';
import { getSQLiteService } from '@/services/persistence/SQLiteService';
import { GameSide } from '@/types/gameplay/GameSessionInterfaces';
import { nowIso } from '@/types/multiplayer/Protocol';
import { logger } from '@/utils/logger';

import {
  _resetCampaignHostRegistry,
  getCampaignHostRegistry,
} from '../CampaignHostRegistry';
import { readCoopMissionOutcome } from '../coopMissionOutcome';
import {
  _resetMatchHostRegistry,
  bootstrapMultiplayerServer,
  getMatchHostRegistry,
} from '../MatchHostRegistry';
import { matchServerHasWork } from '../matchServerWork';
import {
  MissionReplySchema,
  openRouteFixture,
  post,
} from './coopMissionCreate.harness';

jest.mock('@/lib/interventions/GmCampaignArtifactUseDurable', () => {
  const actual = jest.requireActual<
    typeof import('@/lib/interventions/GmCampaignArtifactUseDurable')
  >('@/lib/interventions/GmCampaignArtifactUseDurable');
  return {
    readDurableCampaignArtifactUse: jest.fn(
      actual.readDurableCampaignArtifactUse,
    ),
  };
});

const PILOT = 'pilot-unit-guest';
const environment = { ...process.env };

let fixture: Awaited<ReturnType<typeof openRouteFixture>>;
let missionMatch: string;

const main = () => getSQLiteService().getDatabase();
const hasWork = () => matchServerHasWork(main());

function body(): SerializedCampaignBody {
  const stored = readCampaign(fixture.entry.campaignId);
  assert.ok(stored.kind === 'ok');
  return stored.record.body;
}

const counted = () => body().processedBattleIds ?? [];
const earned = () =>
  body().rosterProjection?.pilots.find(({ pilotId }) => pilotId === PILOT)
    ?.campaignXpEarned;
const vaultXp = () =>
  main()
    .prepare('SELECT total_xp_earned FROM pilots WHERE id = ?')
    .pluck()
    .get(PILOT);

/** Everything the server held in memory is gone, and it starts again. */
async function restart(): Promise<void> {
  _resetCampaignHostRegistry();
  _resetMatchHostRegistry();
  await bootstrapMultiplayerServer();
}

/** Ends the battle while writes to `table` fail, as if the server died there. */
async function finishCutShort(table: string): Promise<void> {
  main().exec(
    ['INSERT', 'UPDATE']
      .map(
        (write) => `CREATE TRIGGER cut_${write} BEFORE ${write} ON ${table}
          BEGIN SELECT RAISE(ABORT, 'the server stopped here'); END;`,
      )
      .join('\n'),
  );
  const host = getMatchHostRegistry().get(missionMatch);
  assert.ok(host);
  await host.handleIntent(
    {
      kind: 'Intent',
      matchId: missionMatch,
      ts: nowIso(),
      playerId: fixture.host.playerId,
      intentId: `finish-${missionMatch}`,
      intent: { kind: 'Concede', side: GameSide.Player },
    },
    'host-connection',
    fixture.host.playerId,
  );
  main().exec('DROP TRIGGER cut_INSERT; DROP TRIGGER cut_UPDATE;');
  expect((await fixture.store.getMatchMeta(missionMatch)).status).toBe(
    'completed',
  );
  // A start before this rule saved the replay and left the campaign alone.
  fixture.store.replayMarks.markSaved(missionMatch);
}

async function closeSession(): Promise<void> {
  const { matchId } = fixture.entry;
  await fixture.store.updateMatchMeta(matchId, {
    status: 'completed',
    coopSessionEndedAt: nowIso(),
  });
  // A session has no replay; the first start after its end says so.
  fixture.store.replayMarks.markNothingToSave(matchId);
}

beforeEach(async () => {
  jest.spyOn(logger, 'error').mockImplementation(() => undefined);
  fixture = await openRouteFixture();
  main()
    .prepare(
      `INSERT INTO pilots (id, name, type, status, gunnery, piloting, rank, created_at, updated_at)
       VALUES (?, 'Ada', 'persistent', 'active', 4, 5, 'MechWarrior', ?, ?)`,
    )
    .run(PILOT, nowIso(), nowIso());
  const response = await post(fixture.request, fixture.host);
  assert.equal(response.status, 201, JSON.stringify(response.body));
  missionMatch = MissionReplySchema.parse(response.body).matchId;
  process.env.MULTIPLAYER_STORE = 'durable';
  process.env.MULTIPLAYER_DB_PATH = fixture.matchPath;
});

afterEach(async () => {
  await fixture.close();
  process.env = { ...environment };
  jest
    .mocked(readDurableCampaignArtifactUse)
    .mockReset()
    .mockImplementation(
      jest.requireActual<
        typeof import('@/lib/interventions/GmCampaignArtifactUseDurable')
      >('@/lib/interventions/GmCampaignArtifactUseDurable')
        .readDurableCampaignArtifactUse,
    );
  jest.restoreAllMocks();
});

it('counts the battle at the next start, once, and has no work after it', async () => {
  await finishCutShort('campaigns');
  expect(counted()).toEqual([]);
  expect(hasWork()).toBe(true);

  await restart();

  expect(counted()).toEqual([missionMatch]);
  expect(earned()).toBeGreaterThan(0);
  expect(vaultXp()).toBe(earned());
  expect(hasWork()).toBe(false);

  const after = body();
  await restart();
  expect(body()).toEqual(after);
  expect(vaultXp()).toBe(earned());
});

it('has the experience after a stop between it and the campaign', async () => {
  await finishCutShort('pilot_campaign_xp');

  await restart();

  expect(counted()).toEqual([missionMatch]);
  expect(earned()).toBeGreaterThan(0);
  expect(vaultXp()).toBe(earned());
});

it('keeps no session open that nobody has joined', async () => {
  await finishCutShort('campaigns');

  await restart();

  expect(counted()).toEqual([missionMatch]);
  expect(getCampaignHostRegistry().size()).toBe(0);
  const stored = readCampaign(fixture.entry.campaignId);
  assert.ok(stored.kind === 'ok');
  // The owner's page saves without a co-op sign-in while nobody plays.
  const { req, res } = createMocks<NextApiRequest, NextApiResponse>({
    method: 'PUT',
    query: { id: fixture.entry.campaignId },
  });
  req.body = { envelope: stored.record, baseVersion: stored.record.version };
  await campaignRoute(req, res);
  expect(res.statusCode).toBe(200);
});

it('counts from its own log when a browser sent the result without one', async () => {
  await finishCutShort('campaigns');
  _resetCampaignHostRegistry();
  const stored = readCampaign(fixture.entry.campaignId);
  assert.ok(stored.kind === 'ok');
  const { record } = stored;
  const meta = await fixture.store.getMatchMeta(missionMatch);
  const fought = await readCoopMissionOutcome(fixture.store, meta);
  assert.ok(fought);
  const unread = {
    ...fought,
    report: { ...fought.report, log: [] },
    unreadableLog: 'packed-text-1:cut',
  };
  const { req, res } = createMocks<NextApiRequest, NextApiResponse>({
    method: 'PUT',
    query: { id: fixture.entry.campaignId },
  });
  req.body = {
    envelope: {
      ...record,
      body: { ...record.body, pendingBattleOutcomes: [unread] },
    },
    baseVersion: record.version,
  };
  await campaignRoute(req, res);
  expect(res.statusCode).toBe(200);

  await restart();

  expect(counted()).toEqual([missionMatch]);
  expect(body().pendingBattleOutcomes ?? []).toEqual([]);
  expect(earned()).toBeGreaterThan(0);
});

it('keeps a session open that was open before', async () => {
  await finishCutShort('campaigns');
  _resetMatchHostRegistry();

  await bootstrapMultiplayerServer();

  expect(counted()).toEqual([missionMatch]);
  expect(getCampaignHostRegistry().get(fixture.entry.matchId)).toBe(
    fixture.entry,
  );
});

it.each<[string, () => Promise<unknown> | void]>([
  ['a battle whose session has ended', closeSession],
  [
    'a battle the game master withdrew',
    () =>
      void jest.mocked(readDurableCampaignArtifactUse).mockReturnValue({
        kind: 'invalidated-artifact',
        artifactKind: 'salvage',
        artifactId: missionMatch,
        branchId: 'corrected',
        revision: 1,
      }),
  ],
  [
    'a campaign without a shared log',
    () => void main().prepare('DELETE FROM campaign_authority_migration').run(),
  ],
  [
    'a campaign that has gone back from its shared log',
    () =>
      void main()
        .prepare(
          "UPDATE campaign_authority_migration SET payload = json_set(payload, '$.state', 'legacy')",
        )
        .run(),
  ],
])('leaves %s alone, and it is no work', async (_name, arrange) => {
  await finishCutShort('campaigns');
  await arrange();

  expect(hasWork()).toBe(false);
  await restart();

  expect(counted()).toEqual([]);
  expect(getCampaignHostRegistry().size()).toBe(0);
});

it('has no work left by a campaign that was deleted', async () => {
  await finishCutShort('campaigns');
  await restart();
  expect(hasWork()).toBe(false);

  deleteCampaign(fixture.entry.campaignId);

  expect(hasWork()).toBe(false);
});

it('counts a battle that waits before its session is ended', async () => {
  await finishCutShort('campaigns');

  await expect(
    getCampaignHostRegistry().endSession(fixture.entry.matchId),
  ).resolves.toBe('ended');

  expect(counted()).toEqual([missionMatch]);
});
