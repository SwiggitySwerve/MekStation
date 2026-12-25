import type { NextApiRequest, NextApiResponse } from 'next';

import { createMocks } from 'node-mocks-http';
/**
 * A co-op battle that ends counts on its campaign once, with no browser
 * asking for it: a real campaign, a real mission match and both databases.
 */
import assert from 'node:assert/strict';

import type { SerializedCampaign } from '@/types/campaign/SerializedCampaign';
import type { IIntent } from '@/types/multiplayer/Protocol';

import { getOrCreateHostInstanceId } from '@/lib/campaign/authority/campaignHostInstance';
import {
  campaignLaunchHeadPorts,
  resolveCampaignLaunchHead,
} from '@/lib/campaign/authority/campaignLaunchHead';
import { saveCampaignRecordThroughJournal } from '@/lib/campaign/authority/campaignRecordJournalSave';
import { readSharedRuleSource } from '@/lib/campaign/authority/sharedCampaignRules';
import { MISSION_DEPLOY_LIMIT } from '@/lib/campaign/coop/missionPlaces';
import { SQLiteEventJournal } from '@/lib/events/journal/SQLiteEventJournal';
import launchAuthority from '@/pages/api/campaigns/[id]/launch-authority';
import { readCampaign } from '@/services/campaignPersistence/CampaignPersistenceService';
import {
  bindCampaignSessionParticipant,
  TACTICAL_SEAT_LIMIT,
} from '@/services/campaignPersistence/CampaignSessionParticipantStore';
import { getSQLiteService } from '@/services/persistence/SQLiteService';
import { getPilotRepository } from '@/services/pilots/PilotRepository';
import { createHostCoopSession } from '@/types/campaign/CoopSession';
import { MissionStatus } from '@/types/campaign/enums/MissionStatus';
import { createContract } from '@/types/campaign/Mission';
import { Money } from '@/types/campaign/Money';
import { createPaymentTerms } from '@/types/campaign/PaymentTerms';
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

/** The host's saved campaign, with the contract the mission is fought for. */
async function saveContract(crewed: boolean): Promise<void> {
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
            ...(crewed && {
              rosterProjection: withCrewMember(stored.body.rosterProjection),
            }),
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

async function launch(ally: boolean, crewed = false): Promise<void> {
  fixture = await openRouteFixture({ ally });
  await saveContract(crewed);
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
      getSQLiteService()
        .getDatabase()
        .prepare(
          `INSERT INTO campaign_participant_cursor
             (campaign_id, grant_id, participant_id, delivery_epoch_id,
              acked_sequence, updated_at)
           VALUES (?, ?, ?, 'epoch-1', ?, ?)`,
        )
        .run(
          entry.campaignId,
          `grant-${participantId}`,
          participantId,
          head.revision,
          nowIso(),
        );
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
