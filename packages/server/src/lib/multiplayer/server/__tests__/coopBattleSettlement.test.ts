import type { NextApiRequest, NextApiResponse } from 'next';

import { createMocks } from 'node-mocks-http';
/**
 * A co-op battle that ends counts on its campaign once, with no browser
 * asking for it: a real campaign, a real mission match and both databases.
 */
import assert from 'node:assert/strict';

import type {
  IBattleCorrection,
  ICorrectableBattlesResponse,
} from '@/types/campaign/BattleCorrection';
import type { IContract } from '@/types/campaign/Mission';
import type { SerializedCampaign } from '@/types/campaign/SerializedCampaign';
import type { IIntent } from '@/types/multiplayer/Protocol';

import { getOrCreateHostInstanceId } from '@/lib/campaign/authority/campaignHostInstance';
import {
  campaignLaunchHeadPorts,
  resolveCampaignLaunchHead,
} from '@/lib/campaign/authority/campaignLaunchHead';
import { saveCampaignRecordThroughJournal } from '@/lib/campaign/authority/campaignRecordJournalSave';
import { readSharedRuleSource } from '@/lib/campaign/authority/sharedCampaignRules';
import { newContractRules } from '@/lib/campaign/contracts/contractCompletion';
import { enemyKeepsField } from '@/lib/campaign/contracts/interception';
import { MISSION_DEPLOY_LIMIT } from '@/lib/campaign/coop/missionPlaces';
import {
  deriveCoopBattleConsequences,
  reconcileCoopBattle,
} from '@/lib/campaign/coop/reconcileCoopBattle';
import {
  applyGrantItems,
  issueDeviceGrant,
} from '@/lib/campaign/delivery/__tests__/appliedGrant.test-helpers';
import { SQLiteEventJournal } from '@/lib/events/journal/SQLiteEventJournal';
import { TACTICAL_SEAT_LIMIT } from '@/lib/events/storeCapabilityPorts';
import { readDurableCampaignArtifactUse } from '@/lib/interventions/GmCampaignArtifactUseDurable';
import correctionHandler from '@/pages/api/campaigns/[id]/battle-corrections';
import launchAuthority from '@/pages/api/campaigns/[id]/launch-authority';
import { readCampaign } from '@/services/campaignPersistence/CampaignPersistenceService';
import {
  bindCampaignSessionParticipant,
  revokeCampaignSessionParticipant,
} from '@/services/campaignPersistence/CampaignSessionParticipantStore';
import { getSQLiteService } from '@/services/persistence/SQLiteService';
import { getPilotRepository } from '@/services/pilots/PilotRepository';
import { createHostCoopSession } from '@/types/campaign/CoopSession';
import { MissionStatus } from '@/types/campaign/enums/MissionStatus';
import { createContract } from '@/types/campaign/Mission';
import { Money } from '@/types/campaign/Money';
import { createPaymentTerms } from '@/types/campaign/PaymentTerms';
import { UnitFinalStatus } from '@/types/combat/CombatOutcome';
import {
  GameEventType,
  GameSide,
} from '@/types/gameplay/GameSessionInterfaces';
import { REPLAY_FIDELITY_READER_MAX_VERSION } from '@/types/gameplay/ReplayFidelityVersion';
import { nowIso } from '@/types/multiplayer/Protocol';
import { getActivePhaseUnitId } from '@/utils/gameplay/gameSessionCore';
import { pendingInitiativeWinner } from '@/utils/gameplay/turnSequence';
import { logger } from '@/utils/logger';

import {
  _resetCampaignHostRegistry,
  getCampaignHostRegistry,
} from '../CampaignHostRegistry';
import { settleCoopMission } from '../coopBattleSettlement';
import { readCoopMissionOutcome } from '../coopMissionOutcome';
import {
  _resetMatchHostRegistry,
  getMatchHostRegistry,
} from '../MatchHostRegistry';
import { missionRequest } from './coopMissionCreate.fixture';
import {
  MissionReplySchema,
  openRouteFixture,
  post,
} from './coopMissionCreate.harness';

jest.mock('@/lib/campaign/contracts/interception', () => {
  const actual = jest.requireActual<
    typeof import('@/lib/campaign/contracts/interception')
  >('@/lib/campaign/contracts/interception');
  return { ...actual, enemyKeepsField: jest.fn(actual.enemyKeepsField) };
});
jest.mock('@/lib/interventions/GmCampaignArtifactUseDurable', () => {
  const actual = jest.requireActual<
    typeof import('@/lib/interventions/GmCampaignArtifactUseDurable')
  >('@/lib/interventions/GmCampaignArtifactUseDurable');
  return {
    ...actual,
    readDurableCampaignArtifactUse: jest.fn(
      actual.readDurableCampaignArtifactUse,
    ),
  };
});
jest.mock('../coopMissionOutcome', () => {
  const actual = jest.requireActual<typeof import('../coopMissionOutcome')>(
    '../coopMissionOutcome',
  );
  return {
    ...actual,
    readCoopMissionOutcome: jest.fn(actual.readCoopMissionOutcome),
  };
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

/** The same unit's result, with the unit destroyed. */
function destroyed<T extends object>(delta: T) {
  return { ...delta, destroyed: true, finalStatus: UnitFinalStatus.Destroyed };
}

/** The roster with one more person in the crew of the guest's unit. */
function withCrewMember(
  roster: SerializedCampaign['body']['rosterProjection'],
): typeof roster {
  const driver = roster?.pilots.find(
    ({ pilotId }) => pilotId === 'pilot-unit-guest',
  );
  assert.ok(roster && driver);
  return {
    ...roster,
    units: roster.units.map((unit) =>
      unit.unitId === 'unit-guest' ? { ...unit, crewIds: ['gunner'] } : unit,
    ),
    pilots: [...roster.pilots, { ...driver, pilotId: 'gunner' }],
  };
}

const CONTRACT_DATES = {
  startDate: '3025-01-01T00:00:00.000Z',
  endDate: '3025-07-01T00:00:00.000Z',
};

/** Saves these changes of the host's campaign. */
async function saveBody(
  changes: Partial<SerializedCampaign['body']>,
): Promise<void> {
  const stored = record();
  const saved = await fixture.entry.host.adoptSavedCheckpoint(() =>
    saveCampaignRecordThroughJournal(
      new SQLiteEventJournal(getSQLiteService().getDatabase(), nowIso),
      {
        purpose: 'checkpoint',
        envelope: { ...stored, body: { ...stored.body, ...changes } },
        baseVersion: stored.version,
        hostInstanceId: getOrCreateHostInstanceId(),
        occurredAt: nowIso(),
      },
    ),
  );
  assert.equal(saved.kind, 'ok');
}

/** The host's saved campaign, with the contract the mission is fought for. */
async function saveContract(
  crewed: boolean,
  severalBattles: boolean,
): Promise<void> {
  const stored = record();
  const terms = createContract({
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
  const contract = severalBattles
    ? {
        ...terms,
        ...CONTRACT_DATES,
        ...newContractRules(CONTRACT_DATES),
      }
    : terms;
  await saveBody({
    coopSession: createHostCoopSession('ROOM', fixture.entry.matchId),
    missions: [['mission-1', contract]],
    ...(crewed && {
      rosterProjection: withCrewMember(stored.body.rosterProjection),
    }),
  });
}

/** The battle destroys these units on its last volley. */
function destroying(isHit: (unitId: string) => boolean): void {
  const { readCoopMissionOutcome: read } = jest.requireActual<
    typeof import('../coopMissionOutcome')
  >('../coopMissionOutcome');
  jest.mocked(readCoopMissionOutcome).mockImplementation(async (...args) => {
    const outcome = await read(...args);
    return (
      outcome && {
        ...outcome,
        unitDeltas: outcome.unitDeltas.map((delta) =>
          isHit(delta.unitId) ? destroyed(delta) : delta,
        ),
      }
    );
  });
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
      intentId: `finish-${missionMatch}`,
      intent: { kind: 'Concede', side: GameSide.Player },
    },
    'host-connection',
    fixture.host.playerId,
  );
  expect((await fixture.store.getMatchMeta(missionMatch)).status).toBe(
    'completed',
  );
}

async function launch(
  ally: boolean,
  crewed = false,
  severalBattles = false,
): Promise<void> {
  fixture = await openRouteFixture({ ally });
  await saveContract(crewed, severalBattles);
  await launchNext();
}

async function launchNext(): Promise<void> {
  const request = missionRequest(fixture.entry);
  const response = await post(
    { ...request, config: { ...request.config, contractId: 'mission-1' } },
    fixture.host,
  );
  assert.equal(response.status, 201, JSON.stringify(response.body));
  missionMatch = MissionReplySchema.parse(response.body).matchId;
}

beforeEach(async () => {
  await launch(false);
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
  // The saved battle keeps the enemy's prices for the day's salvage.
  const [applied] = after.body.recentlyAppliedOutcomes ?? [];
  expect(
    Object.values(applied?.opponentNewPrices ?? {})[0]?.cBills,
  ).toBeGreaterThan(0);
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
    result: 'defeat',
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

it('does not count a battle sealed while its result waited, until it no longer is', async () => {
  jest.spyOn(logger, 'error').mockImplementation(() => undefined);
  jest
    .mocked(readCoopMissionOutcome)
    .mockRejectedValueOnce(new Error('the server stopped here'));
  await finish();
  const meta = await fixture.store.getMatchMeta(missionMatch);
  const before = record();
  const isSealed = jest.mocked(readDurableCampaignArtifactUse);
  const readSeal = isSealed.getMockImplementation();
  isSealed.mockClear();
  let release = (): void => undefined;
  const held = fixture.entry.host.runBatchExclusive(
    () => new Promise<void>((resolve) => (release = resolve)),
  );

  const settled = settleCoopMission(fixture.store, meta);
  // The battle was asked about once, and its result is in the queue.
  while (isSealed.mock.calls.length === 0)
    await new Promise((resolve) => setTimeout(resolve, 1));
  isSealed.mockReturnValue({
    kind: 'invalidated-artifact',
    artifactKind: 'salvage',
    artifactId: missionMatch,
    branchId: 'corrected',
    revision: 3,
  });
  release();
  await held;
  const isCounted = await settled;
  isSealed.mockReset();
  isSealed.mockImplementation(readSeal);

  expect(isCounted).toBe(false);
  expect(record()).toEqual(before);
  expect(await settleCoopMission(fixture.store, meta)).toBe(true);
  expect(record().body.processedBattleIds).toEqual([missionMatch]);
  expect(await results()).toHaveLength(1);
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

it("gives a unit's further crew the experience of the battle as well", async () => {
  await fixture.close();
  await launch(false, true);

  await finish();

  const [driver, gunner] = ['pilot-unit-guest', 'gunner'].map(rosterPilot);
  expect(gunner?.campaignXpEarned).toBeGreaterThan(0);
  expect(gunner?.campaignMissions).toBe(driver?.campaignMissions);
  const [result] = await results();
  expect(result.payload).toMatchObject({
    pilots: expect.arrayContaining([
      expect.objectContaining({ pilotId: 'gunner', xp: gunner?.xp }),
    ]),
  });
});

it('gives the experience to the crew who launched, though they were moved since', async () => {
  await fixture.close();
  await launch(false, true);
  const roster = record().body.rosterProjection;
  assert.ok(roster);
  await saveBody({
    rosterProjection: {
      ...roster,
      units: roster.units.map((unit) =>
        unit.unitId === 'unit-guest' ? { ...unit, crewIds: ['late'] } : unit,
      ),
      pilots: roster.pilots.flatMap((pilot) =>
        pilot.pilotId === 'gunner'
          ? [
              { ...pilot, assignedUnitId: undefined },
              { ...pilot, pilotId: 'late' },
            ]
          : [pilot],
      ),
    },
  });

  await finish();

  expect(rosterPilot('gunner')?.campaignMissions).toBe(
    rosterPilot('pilot-unit-guest')?.campaignMissions,
  );
  expect(rosterPilot('gunner')?.campaignXpEarned).toBeGreaterThan(0);
  expect(rosterPilot('late')?.campaignXpEarned).toBe(0);
});

it('counts a battle whose unit has left the roster, and does not bring the unit back', async () => {
  const stored = record();
  const roster = stored.body.rosterProjection;
  assert.ok(roster);
  destroying((unitId) => unitId === 'unit-guest');
  await saveBody({
    forces: stored.body.forces.map(([id, force]) => [
      id,
      {
        ...force,
        unitIds: force.unitIds.filter((unitId) => unitId !== 'unit-guest'),
      },
    ]),
    rosterProjection: {
      ...roster,
      units: roster.units.filter(({ unitId }) => unitId !== 'unit-guest'),
    },
  });

  await finish();

  const { body } = record();
  expect(body.processedBattleIds).toEqual([missionMatch]);
  // Sold is sold: the battle does not bring the unit back.
  expect(body.rosterProjection?.units.map(({ unitId }) => unitId)).toEqual(
    roster.units
      .map(({ unitId }) => unitId)
      .filter((id) => id !== 'unit-guest'),
  );
  expect(Object.keys(fixture.entry.host.getState().rosterUnits)).toEqual([
    'unit-host',
  ]);
});

describe('the game master corrects a counted battle', () => {
  const salvagePool = () => fixture.entry.host.getState().salvagePool;

  async function call<T>(
    method: 'GET' | 'POST',
    body?: object,
    identity: typeof fixture.host | null = fixture.host,
  ): Promise<{ readonly status: number; readonly body: T }> {
    const { req, res } = createMocks<NextApiRequest, NextApiResponse>({
      method,
      query: { id: fixture.entry.campaignId },
      headers: identity
        ? { authorization: `Bearer ${identity.wireToken}` }
        : {},
    });
    req.body = body;
    await correctionHandler(req, res);
    return { status: res.statusCode, body: res._getJSONData() as T };
  }
  const list = async () =>
    (await call<ICorrectableBattlesResponse>('GET')).body;
  const request = (
    matchId: string,
    baseVersion: number,
    correction: IBattleCorrection,
  ) => ({ matchId, baseVersion, correction, reason: 'The volley missed.' });

  afterEach(() => {
    jest
      .mocked(readCoopMissionOutcome)
      .mockImplementation(
        jest.requireActual<typeof import('../coopMissionOutcome')>(
          '../coopMissionOutcome',
        ).readCoopMissionOutcome,
      );
  });

  it('goes back and counts the corrected result once, for everyone', async () => {
    destroying((id) => id === 'unit-guest' || id.startsWith('coop-opponent:'));
    const before = record().body;
    await finish();
    const wrong = record().body;
    // The enemy held the field, so the players got no salvage.
    expect(salvagePool()).toBe(0);
    const readiness = (unitId: string) =>
      record().body.rosterProjection?.units.find(
        (unit) => unit.unitId === unitId,
      )?.readiness;
    expect(readiness('unit-guest')).toBe('Destroyed');

    const listed = await list();
    const [battle] = listed.battles;
    const enemies = battle.units.filter(({ company }) => !company);
    const heard: string[] = [];
    fixture.entry.host.subscribe((event) => heard.push(event.type));
    const answer = await call(
      'POST',
      request(missionMatch, listed.version, {
        winner: GameSide.Player,
        units: { 'unit-guest': 'spared', [enemies[0].unitId]: 'spared' },
      }),
    );
    expect(answer).toMatchObject({ status: 200 });

    const after = record().body;
    expect(after.processedBattleIds).toEqual([missionMatch]);
    expect(after.pendingBattleOutcomes ?? []).toEqual([]);
    expect(after.recentlyAppliedOutcomes).toHaveLength(1);
    expect(after.recentlyAppliedOutcomes?.[0].report.winner).toBe(
      GameSide.Player,
    );
    expect(readiness('unit-guest')).toBe('Ready');
    // Paid once, as a victory and not as the defeat before it.
    const paid = (body: typeof after) =>
      body.finances.balance - before.finances.balance;
    expect(paid(after)).toBeGreaterThan(paid(wrong));
    expect(after.battleCorrections).toMatchObject([
      { matchId: missionMatch, reason: 'The volley missed.' },
    ]);
    // The winner salvages the enemies on the field; the spared one got away.
    expect(salvagePool()).toBe((enemies.length - 1) * 50_000);
    expect(fixture.entry.host.getState().balance).toBe(after.finances.balance);
    expect(fixture.entry.host.getState().rosterUnits['unit-guest'].status).toBe(
      'operational',
    );
    // The players hear of the going back, then of the battle.
    expect(heard).toEqual([
      'CampaignSnapshotPublished',
      'BattleResultRecorded',
      'CampaignSnapshotPublished',
    ]);

    // Nothing puts the first result back, not even a new server.
    _resetCampaignHostRegistry();
    await getCampaignHostRegistry().getOrCreate(fixture.entry.matchId);
    await settleCoopMission(
      fixture.store,
      await fixture.store.getMatchMeta(missionMatch),
    );
    expect(record().body).toEqual(after);
  });

  it('counts the waiting correction, not the first result, after a failure', async () => {
    jest.spyOn(logger, 'error').mockImplementation(() => undefined);
    await finish();
    const { version } = await list();
    // The trial also reads the pilots. Interrupt settlement only after
    // the corrected result is durably waiting on the campaign.
    const repository = getPilotRepository();
    const read = repository.getById.bind(repository);
    const stop = jest.spyOn(repository, 'getById').mockImplementation((id) => {
      if (
        !record().body.pendingBattleOutcomes?.some(
          ({ matchId }) => matchId === missionMatch,
        )
      )
        return read(id);
      stop.mockRestore();
      throw new Error('the server stopped here');
    });
    await call(
      'POST',
      request(missionMatch, version, { winner: GameSide.Player }),
    );
    expect(record().body.processedBattleIds ?? []).toEqual([]);
    expect(record().body.pendingBattleOutcomes).toMatchObject([
      { matchId: missionMatch, report: { winner: GameSide.Player } },
    ]);

    await settleCoopMission(
      fixture.store,
      await fixture.store.getMatchMeta(missionMatch),
    );
    expect(record().body.processedBattleIds).toEqual([missionMatch]);
    expect(record().body.recentlyAppliedOutcomes?.[0].report.winner).toBe(
      GameSide.Player,
    );
  });

  it('is for the game master alone, and not while a battle is fought', async () => {
    await fixture.close();
    await launch(false, false, true);
    await finish();
    const first = missionMatch;
    const { version } = await list();
    const correct = request(first, version, { winner: GameSide.Player });
    const counted = record();
    expect(await call('POST', correct, null)).toMatchObject({ status: 401 });
    expect(await call('POST', correct, fixture.guest)).toMatchObject({
      status: 403,
    });
    expect(await call('GET', undefined, fixture.guest)).toMatchObject({
      status: 403,
    });
    expect(record()).toEqual(counted);

    await launchNext();
    const fighting = record();
    expect(await call('POST', correct)).toMatchObject({
      status: 422,
      body: { error: expect.stringContaining('still being fought') },
    });
    expect(record()).toEqual(fighting);
  });

  describe('while the seat of the game master', () => {
    const forgetSeat = (playerId: string) =>
      getSQLiteService()
        .getDatabase()
        .prepare(
          `DELETE FROM campaign_session_participant WHERE participant_id = ?`,
        )
        .run(playerId);
    const revoke = () =>
      revokeCampaignSessionParticipant({
        campaignId: fixture.entry.campaignId,
        sessionId: fixture.entry.matchId,
        participantId: fixture.host.playerId,
        revokedAt: nowIso(),
      });
    const correct = async (version: number) =>
      call('POST', request(missionMatch, version, { winner: GameSide.Player }));
    /** The correction waits for the lock while `first` runs under it. */
    async function correctBehind(first: () => unknown) {
      const { host } = fixture.entry;
      const { version } = await list();
      const asked = jest.spyOn(host, 'adoptSavedCheckpoint');
      let release = (): void => undefined;
      const held = host.runBatchExclusive(async () => {
        await new Promise<void>((resolve) => (release = resolve));
        first();
      });
      const answer = correct(version);
      while (asked.mock.calls.length === 0)
        await new Promise((resolve) => setTimeout(resolve, 1));
      release();
      await held;
      return answer;
    }
    const saved = async () => [
      record(),
      await fixture.entry.host.getEventLog().getCampaignEvents(0),
    ];
    const REFUSED = {
      status: 403,
      body: { error: 'Only the game master can correct a battle.' },
    };

    beforeEach(finish);

    it('is gone, refuses it and does not list the battles', async () => {
      const { version } = await list();
      const before = await saved();
      revoke();

      expect(await correct(version)).toEqual(REFUSED);
      expect(await call('GET')).toEqual(REFUSED);
      // Nor is a game master without players a new one.
      forgetSeat(fixture.guest.playerId);
      expect(await correct(version)).toEqual(REFUSED);
      expect(await saved()).toEqual(before);
    });

    it('goes while it waits, refuses it', async () => {
      const before = await saved();

      expect(await correctBehind(revoke)).toEqual({
        status: 422,
        body: { error: 'The co-op session has changed. Load the page again.' },
      });
      expect(await saved()).toEqual(before);
    });

    it('stands, takes one that waited, once', async () => {
      expect(await correctBehind(() => undefined)).toMatchObject({
        status: 200,
      });
      const { body } = record();
      expect(body.processedBattleIds).toEqual([missionMatch]);
      expect(body.battleCorrections).toHaveLength(1);
      expect(body.recentlyAppliedOutcomes?.[0].report.winner).toBe(
        GameSide.Player,
      );
    });

    it('was never given: takes it only from a host who has no players yet', async () => {
      const { version } = await list();
      forgetSeat(fixture.host.playerId);
      expect(await correct(version)).toEqual(REFUSED);

      forgetSeat(fixture.guest.playerId);
      expect(await correct(version)).toMatchObject({ status: 200 });
      expect(record().body.battleCorrections).toHaveLength(1);
    });
  });

  it('takes back the salvage of a lost battle that ended at the same moment', async () => {
    const SECOND = 'coop-second';
    const { readCoopMissionOutcome: read } = jest.requireActual<
      typeof import('../coopMissionOutcome')
    >('../coopMissionOutcome');
    /** Won, with one enemy left on the field as salvage. */
    jest
      .mocked(readCoopMissionOutcome)
      .mockImplementation(async (store, meta) => {
        const fought = await read(store, { ...meta, matchId: missionMatch });
        if (!fought) return fought;
        const wreck = fought.unitDeltas.find(
          ({ side }) => side === GameSide.Opponent,
        );
        return {
          ...fought,
          matchId: meta.matchId,
          report: {
            ...fought.report,
            matchId: meta.matchId,
            winner: GameSide.Player,
          },
          unitDeltas: fought.unitDeltas.map((delta) =>
            delta === wreck ? destroyed(delta) : delta,
          ),
        };
      });
    // The second battle's salvage is logged before the first battle counts.
    const settled = jest.mocked(readCoopMissionOutcome);
    const whole = settled.getMockImplementation()!;
    let logged = false;
    settled.mockImplementation(async (store, meta) => {
      const outcome = await whole(store, meta);
      if (outcome && !logged) {
        logged = true;
        await reconcileCoopBattle(
          fixture.entry.host,
          deriveCoopBattleConsequences({
            outcome: {
              ...outcome,
              matchId: SECOND,
              report: { ...outcome.report, matchId: SECOND },
            },
            campaign: { id: fixture.entry.campaignId },
            missions: new Map(record().body.missions),
            missionPayout: 0,
            designations: {},
          }),
        );
      }
      return outcome;
    });
    await finish();
    expect(record().body.processedBattleIds).toEqual([missionMatch]);
    const meta = await fixture.store.getMatchMeta(missionMatch);
    expect(
      await settleCoopMission(fixture.store, { ...meta, matchId: SECOND }),
    ).toBe(true);
    expect(record().body.processedBattleIds).toEqual([missionMatch, SECOND]);
    const both = salvagePool();
    expect(both).toBeGreaterThan(0);

    const { version } = await list();
    expect(
      await call(
        'POST',
        request(missionMatch, version, { pilotHits: { 'unit-guest': 1 } }),
      ),
    ).toMatchObject({ status: 200 });
    expect(record().body.battleCorrections?.[0].lost.battleIds).toEqual([
      SECOND,
    ]);
    expect(salvagePool()).toBe(both / 2);
  });

  /** The battle now being fought is an interception, and the players win it. */
  async function winAnInterception(): Promise<void> {
    const [[, contract]] = record().body.missions;
    const intercepted = {
      id: 'own',
      encounterId: 'own',
      matchId: missionMatch,
      interceptedFrom: { battleId: 'main', unitIds: [] },
    };
    await saveBody({
      missions: [
        [
          'mission-1',
          { ...contract, battles: [intercepted] } as unknown as IContract,
        ],
      ],
    });
    const { readCoopMissionOutcome: read } = jest.requireActual<
      typeof import('../coopMissionOutcome')
    >('../coopMissionOutcome');
    jest
      .mocked(readCoopMissionOutcome)
      .mockImplementation(async (store, meta) => {
        const fought = await read(store, meta);
        const wreck = fought?.unitDeltas.find(
          ({ side }) => side === GameSide.Opponent,
        );
        return (
          fought && {
            ...fought,
            report: { ...fought.report, winner: GameSide.Player },
            unitDeltas: fought.unitDeltas.map((delta) =>
              delta === wreck ? destroyed(delta) : delta,
            ),
          }
        );
      });
  }
  const correct = async (correction: IBattleCorrection) =>
    call('POST', request(missionMatch, (await list()).version, correction));

  it('pays nothing for an interception when it is corrected', async () => {
    await winAnInterception();
    await finish();
    expect(salvagePool()).toBe(0);
    expect(await correct({ pilotHits: { 'unit-guest': 1 } })).toMatchObject({
      status: 200,
    });
    expect(salvagePool()).toBe(0);
  });

  // Co-op paid the winner before it asked whether the battle was intercepted.
  it('keeps what an interception was paid when the battle is corrected', async () => {
    await winAnInterception();
    // The count pays by the winner alone, as it used to.
    jest.mocked(enemyKeepsField).mockReturnValue(false);
    await finish();
    jest
      .mocked(enemyKeepsField)
      .mockImplementation(
        jest.requireActual<
          typeof import('@/lib/campaign/contracts/interception')
        >('@/lib/campaign/contracts/interception').enemyKeepsField,
      );
    const paid = salvagePool();
    // 50,000 for each enemy unit left on the field.
    expect(paid).toBeGreaterThan(50_000);

    expect(await correct({ pilotHits: { 'unit-guest': 1 } })).toMatchObject({
      status: 200,
    });
    expect(salvagePool()).toBe(paid);

    // A second correction values the battle as the first did.
    const [battle] = (await list()).battles;
    const wreck = battle.units.find((unit) => !unit.company && unit.destroyed);
    assert.ok(wreck);
    expect(
      await correct({ units: { [wreck.unitId]: 'spared' } }),
    ).toMatchObject({ status: 200 });
    expect(salvagePool()).toBe(paid - 50_000);
  });

  it('gives the battle after a lost one a match of its own', async () => {
    await fixture.close();
    await launch(false, false, true);
    await finish();
    const first = missionMatch;
    await launchNext();
    await finish();
    const lost = missionMatch;
    expect(record().body.processedBattleIds).toEqual([first, lost]);

    const listed = await list();
    expect(
      await call(
        'POST',
        request(first, listed.version, { winner: GameSide.Player }),
      ),
    ).toMatchObject({ status: 200 });
    expect(record().body.battleCorrections?.[0].lost.battleIds).toEqual([lost]);

    await launchNext();
    expect([first, lost]).not.toContain(missionMatch);
    expect((await fixture.store.getMatchMeta(missionMatch)).status).toBe(
      'active',
    );
    await finish();
    expect(record().body.processedBattleIds).toEqual([
      lost,
      first,
      missionMatch,
    ]);
  });
});

describe('three players deploy', () => {
  beforeEach(async () => {
    await fixture.close();
    await launch(true);
  });

  const battle = () => {
    const host = getMatchHostRegistry().get(missionMatch);
    assert.ok(host);
    return host;
  };

  /** Join the battle the way a browser's socket does. */
  async function join(playerId: string) {
    const socket = {
      readyState: 1,
      send: () => undefined,
      close: () => undefined,
    };
    assert.notEqual(await battle().admitSocket(socket, playerId), null);
    await battle().handleSessionJoin(
      socket,
      playerId,
      undefined,
      undefined,
      undefined,
      REPLAY_FIDELITY_READER_MAX_VERSION,
    );
    return socket;
  }

  let orders = 0;
  async function order(playerId: string, intent: IIntent['intent']) {
    const replies = await battle().handleIntent(
      {
        kind: 'Intent',
        matchId: missionMatch,
        ts: nowIso(),
        playerId,
        intentId: `three-${(orders += 1)}`,
        intent,
      },
      `${playerId}-connection`,
      playerId,
    );
    return replies.every((reply) => reply.kind !== 'Error');
  }

  /** Give the order as each player in turn; who was obeyed. */
  async function obeyed(unitId: string, owner: string, players: string[]) {
    const accepted: string[] = [];
    // The owner last: an accepted order ends the unit's activation.
    for (const playerId of [...players.filter((id) => id !== owner), owner])
      if (await order(playerId, { kind: 'Pass', unitId }))
        accepted.push(playerId);
    return accepted;
  }

  const session = () => battle().getSessionForTests();
  const controlChanges = async () =>
    (await fixture.store.getEvents(missionMatch))
      .filter((event) => event.type === GameEventType.UnitControlChanged)
      .map((event) => event.payload);

  it('fields three players, waits for and replaces a dropped one, survives a restart and counts once', async () => {
    const { host, guest, ally, entry } = fixture;
    const players = [host.playerId, guest.playerId, ally.playerId];
    const meta = await fixture.store.getMatchMeta(missionMatch);
    expect(meta.coopMission?.deployingPlayerIds).toEqual([...players].sort());
    const owners = new Map(
      (meta.unitBootstrap ?? []).flatMap(({ unitId, ownerPlayerId }) =>
        ownerPlayerId ? [[unitId, ownerPlayerId] as const] : [],
      ),
    );
    expect(Object.fromEntries(owners)).toEqual({
      'unit-host': host.playerId,
      'unit-guest': guest.playerId,
      'unit-ally': ally.playerId,
    });
    const hexes = Object.values(session().currentState.units).map(
      ({ position }) => `${position.q},${position.r}`,
    );
    expect(hexes.length).toBeGreaterThan(3);
    expect(new Set(hexes).size).toBe(hexes.length);

    await join(host.playerId);
    await join(guest.playerId);
    const allySocket = await join(ally.playerId);

    // Each unit, when it is the active one, obeys its owner alone.
    const commanded: string[] = [];
    for (let step = 0; step < 40 && commanded.length < 3; step += 1) {
      const unitId = getActivePhaseUnitId(session());
      const owner = unitId === null ? undefined : owners.get(unitId);
      if (unitId === null || !owner) {
        const winner = pendingInitiativeWinner(session());
        assert.ok(
          await order(host.playerId, {
            kind: 'AdvancePhase',
            ...(winner === 'player' ? { firstMover: winner } : {}),
          }),
        );
        continue;
      }
      if (commanded.includes(unitId)) {
        assert.ok(await order(owner, { kind: 'Pass', unitId }));
        continue;
      }
      expect(await obeyed(unitId, owner, players)).toEqual([owner]);
      commanded.push(unitId);
    }
    expect(commanded.sort()).toEqual(['unit-ally', 'unit-guest', 'unit-host']);

    // The third player drops: the battle waits, then the host takes over.
    jest.useFakeTimers({
      doNotFake: ['Date', 'nextTick', 'queueMicrotask', 'setImmediate'],
    });
    battle().detachSocket(allySocket);
    const idle = () =>
      battle().sendReplay(
        { readyState: 1, send: () => undefined, close: () => undefined },
        Number.MAX_SAFE_INTEGER,
      );
    await idle();
    expect(battle().isPausedForReconnect()).toBe(true);
    jest.advanceTimersByTime(60_000);
    await idle();
    jest.useRealTimers();
    const takeover = {
      unitId: 'unit-ally',
      ownerPlayerId: ally.playerId,
      controllerPlayerId: host.playerId,
      reason: 'owner-disconnected',
    };
    expect(await controlChanges()).toEqual([expect.objectContaining(takeover)]);
    expect(battle().isPausedForReconnect()).toBe(false);

    // The server dies and another recovers the same battle.
    const close = jest
      .spyOn(fixture.store, 'closeMatch')
      .mockResolvedValue(undefined);
    await getMatchHostRegistry().closeMatch(missionMatch);
    close.mockRestore();
    _resetMatchHostRegistry();
    assert.ok(await getMatchHostRegistry().getOrCreate(missionMatch));
    expect(session().currentState.units['unit-ally'].controllerPlayerId).toBe(
      host.playerId,
    );
    await join(host.playerId);
    await join(guest.playerId);
    await join(ally.playerId);

    assert.ok(
      await order(host.playerId, { kind: 'Concede', side: GameSide.Player }),
    );
    expect((await fixture.store.getMatchMeta(missionMatch)).status).toBe(
      'completed',
    );
    await settleCoopMission(
      fixture.store,
      await fixture.store.getMatchMeta(missionMatch),
    );
    await settleCoopMission(
      fixture.store,
      await fixture.store.getMatchMeta(missionMatch),
    );
    expect(record().body.processedBattleIds).toEqual([missionMatch]);
    expect(await results()).toHaveLength(1);

    // A fourth person has no seat to join, so no force to bring.
    expect(
      bindCampaignSessionParticipant({
        campaignId: entry.campaignId,
        sessionId: entry.matchId,
        participantId: 'fourth',
        seat: 'player',
        boundAt: nowIso(),
      }),
    ).toEqual({ kind: 'tactical-seats-full', limit: 2 });
    expect(TACTICAL_SEAT_LIMIT + 1).toBe(MISSION_DEPLOY_LIMIT);
  });

  it('refuses a request naming a fourth force', async () => {
    const request = missionRequest(fixture.entry);
    const contributions = request.coopCampaign.contributions;
    const response = await post(
      {
        ...request,
        coopCampaign: {
          ...request.coopCampaign,
          contributions: [...contributions, contributions[0]],
        },
      },
      fixture.host,
    );
    expect(response.status).toBe(400);
    expect(response.body).toMatchObject({
      details: [{ path: 'coopCampaign.contributions' }],
    });
  });

  it('gives the launch screen all three deploying forces', async () => {
    const { entry } = fixture;
    const head = resolveCampaignLaunchHead(
      campaignLaunchHeadPorts(),
      entry.campaignId,
    );
    assert.ok(head.kind === 'head');
    // Both players have seen everything, which the launch requires.
    for (const participantId of [fixture.guest.playerId, fixture.ally.playerId])
      await applyGrantItems(issueDeviceGrant(entry.campaignId, participantId));
    const { req, res } = createMocks<NextApiRequest, NextApiResponse>({
      method: 'POST',
      query: { id: entry.campaignId },
    });
    req.body = {
      missionId: 'mission-1',
      sessionId: entry.matchId,
      expectedHead: {
        branchId: head.branchId,
        revision: head.revision,
        effectiveGeneration: head.effectiveGeneration,
      },
    };
    await launchAuthority(req, res);
    expect(res._getJSONData()).toMatchObject({
      kind: 'materialized',
      slots: [{ slot: 1 }, { slot: 2 }, { slot: 3 }],
    });
  });
});
