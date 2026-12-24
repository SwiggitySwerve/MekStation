/**
 * A co-op battle that ends counts on its campaign once, with no browser
 * asking for it: a real campaign, a real mission match and both databases.
 */
import assert from 'node:assert/strict';

import type { SerializedCampaign } from '@/types/campaign/SerializedCampaign';

import { getOrCreateHostInstanceId } from '@/lib/campaign/authority/campaignHostInstance';
import { saveCampaignRecordThroughJournal } from '@/lib/campaign/authority/campaignRecordJournalSave';
import { readSharedRuleSource } from '@/lib/campaign/authority/sharedCampaignRules';
import { SQLiteEventJournal } from '@/lib/events/journal/SQLiteEventJournal';
import { readCampaign } from '@/services/campaignPersistence/CampaignPersistenceService';
import { getSQLiteService } from '@/services/persistence/SQLiteService';
import { getPilotRepository } from '@/services/pilots/PilotRepository';
import { createHostCoopSession } from '@/types/campaign/CoopSession';
import { MissionStatus } from '@/types/campaign/enums/MissionStatus';
import { createContract } from '@/types/campaign/Mission';
import { Money } from '@/types/campaign/Money';
import { createPaymentTerms } from '@/types/campaign/PaymentTerms';
import { GameSide } from '@/types/gameplay/GameSessionInterfaces';
import { nowIso } from '@/types/multiplayer/Protocol';
import { logger } from '@/utils/logger';

import {
  _resetCampaignHostRegistry,
  getCampaignHostRegistry,
} from '../CampaignHostRegistry';
import { settleCoopMission } from '../coopBattleSettlement';
import { readCoopMissionOutcome } from '../coopMissionOutcome';
import { getMatchHostRegistry } from '../MatchHostRegistry';
import { missionRequest } from './coopMissionCreate.fixture';
import {
  MissionReplySchema,
  openRouteFixture,
  post,
} from './coopMissionCreate.harness';

jest.mock('../coopMissionOutcome', () => {
  const actual = jest.requireActual<typeof import('../coopMissionOutcome')>(
    '../coopMissionOutcome',
  );
  return { readCoopMissionOutcome: jest.fn(actual.readCoopMissionOutcome) };
});

type Fixture = Awaited<ReturnType<typeof openRouteFixture>>;

let fixture: Fixture;
let missionMatch: string;

function record(): SerializedCampaign {
  const stored = readCampaign(fixture.entry.campaignId);
  assert.ok(stored.kind === 'ok');
  return stored.record;
}

const results = async () =>
  (await fixture.entry.host.getEventLog().getCampaignEvents(0)).filter(
    (event) => event.type === 'BattleResultRecorded',
  );

const rosterPilot = (pilotId: string) =>
  record().body.rosterProjection?.pilots.find((row) => row.pilotId === pilotId);

/** The host's saved campaign, with the contract the mission is fought for. */
async function saveContract(): Promise<void> {
  const stored = record();
  const contract = createContract({
    id: 'mission-1',
    name: 'Raid on Hesperus II',
    employerId: 'davion',
    targetId: 'liao',
    status: MissionStatus.ACTIVE,
    paymentTerms: createPaymentTerms({
      basePayment: new Money(90_000),
      successPayment: new Money(60_000),
      partialPayment: new Money(30_000),
      failurePayment: new Money(10_000),
      salvagePercent: 0,
      transportPayment: new Money(0),
      supportPayment: new Money(0),
    }),
  });
  const saved = await fixture.entry.host.adoptSavedCheckpoint(() =>
    saveCampaignRecordThroughJournal(
      new SQLiteEventJournal(getSQLiteService().getDatabase(), nowIso),
      {
        purpose: 'checkpoint',
        envelope: {
          ...stored,
          body: {
            ...stored.body,
            coopSession: createHostCoopSession('ROOM', fixture.entry.matchId),
            missions: [['mission-1', contract]],
          },
        },
        baseVersion: stored.version,
        hostInstanceId: getOrCreateHostInstanceId(),
        occurredAt: nowIso(),
      },
    ),
  );
  assert.equal(saved.kind, 'ok');
}

/** The players give up, which ends the battle and the contract. */
async function finish(): Promise<void> {
  const host = getMatchHostRegistry().get(missionMatch);
  assert.ok(host);
  await host.handleIntent(
    {
      kind: 'Intent',
      matchId: missionMatch,
      ts: nowIso(),
      playerId: fixture.host.playerId,
      intentId: 'finish',
      intent: { kind: 'Concede', side: GameSide.Player },
    },
    'host-connection',
    fixture.host.playerId,
  );
  expect((await fixture.store.getMatchMeta(missionMatch)).status).toBe(
    'completed',
  );
}

beforeEach(async () => {
  fixture = await openRouteFixture();
  await saveContract();
  const request = missionRequest(fixture.entry);
  const response = await post(
    { ...request, config: { ...request.config, contractId: 'mission-1' } },
    fixture.host,
  );
  assert.equal(response.status, 201, JSON.stringify(response.body));
  missionMatch = MissionReplySchema.parse(response.body).matchId;
});

afterEach(async () => {
  await fixture.close();
  jest.restoreAllMocks();
});

it('counts the battle as soon as it ends, and tells everyone what it earned', async () => {
  const before = record();
  expect(before.body.processedBattleIds ?? []).toEqual([]);
  const heard: string[] = [];
  fixture.entry.host.subscribe((event) => heard.push(event.type));

  await finish();

  const after = record();
  expect(after.body.processedBattleIds).toEqual([missionMatch]);
  const pay = after.body.finances.balance - before.body.finances.balance;
  const pilot = rosterPilot('pilot-unit-guest');
  expect(pay).toBeGreaterThan(0);
  expect(pilot?.campaignXpEarned).toBeGreaterThan(0);
  expect(heard).toEqual(
    expect.arrayContaining([
      'CampaignSnapshotPublished',
      'BattleResultRecorded',
    ]),
  );
  const [result, ...more] = await results();
  expect(more).toEqual([]);
  expect(result.payload).toEqual({
    battleId: missionMatch,
    contractPay: pay,
    pilots: expect.arrayContaining([
      {
        pilotId: 'pilot-unit-guest',
        xp: pilot?.xp,
        campaignXpEarned: pilot?.campaignXpEarned,
      },
    ]),
  });
  expect(fixture.entry.host.getState().balance).toBe(
    after.body.finances.balance,
  );
});

it('leaves a campaign log whose rules can still be read and reviewed', async () => {
  await finish();

  const { campaignId, matchId, host } = fixture.entry;
  const source = readSharedRuleSource(getSQLiteService().getDatabase(), {
    campaignId,
    matchId,
  });
  expect(source.record.body.processedBattleIds).toEqual([missionMatch]);
  expect(source.journalState).toEqual(host.getState());
});

it('counts it once however often, and however many at a time, it is asked for', async () => {
  await finish();
  const after = record();
  const sequence = await fixture.entry.host.getEventLog().nextSequence();
  const meta = await fixture.store.getMatchMeta(missionMatch);

  expect(
    await Promise.all(
      [1, 2, 3].map(() => settleCoopMission(fixture.store, meta)),
    ),
  ).toEqual([true, true, true]);

  expect(record()).toEqual(after);
  expect(await fixture.entry.host.getEventLog().nextSequence()).toBe(sequence);
});

it('finishes the job when the session is opened again after the server stopped', async () => {
  jest.spyOn(logger, 'error').mockImplementation(() => undefined);
  jest
    .mocked(readCoopMissionOutcome)
    .mockRejectedValueOnce(new Error('the server stopped here'));
  await finish();
  expect(record().body.processedBattleIds ?? []).toEqual([]);

  _resetCampaignHostRegistry();
  await getCampaignHostRegistry().getOrCreate(fixture.entry.matchId);

  expect(record().body.processedBattleIds).toEqual([missionMatch]);
  expect(await results()).toHaveLength(1);
});

it('gives the pilot one record of the battle and its experience once', async () => {
  getSQLiteService()
    .getDatabase()
    .prepare(
      `INSERT INTO pilots (id, name, type, status, gunnery, piloting, rank, created_at, updated_at)
       VALUES ('pilot-unit-guest', 'Ada', 'persistent', 'active', 4, 5, 'MechWarrior', ?, ?)`,
    )
    .run(nowIso(), nowIso());

  await finish();
  await settleCoopMission(
    fixture.store,
    await fixture.store.getMatchMeta(missionMatch),
  );

  const pilot = getPilotRepository().getById('pilot-unit-guest');
  expect(pilot?.battleRecords?.map(({ matchId }) => matchId)).toEqual([
    missionMatch,
  ]);
  const earned = rosterPilot('pilot-unit-guest')?.campaignXpEarned;
  expect(earned).toBeGreaterThan(0);
  expect(pilot?.career?.totalXpEarned).toBe(earned);
});
