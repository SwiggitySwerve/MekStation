/**
 * @jest-environment node
 *
 * Ten missions of one staged contract, one after another, on one campaign: a
 * game master and two players, real hosted matches from the create route,
 * ended by real intents and counted by the server, with dropped sockets and
 * restarts along the way. The game master deploys a force too and is the
 * only one who can concede; the enemy side cannot be conceded, so it is
 * beaten by fighting.
 *
 * Each mission is a test of its own and goes on where the one before it ended.
 * They stay in one file, because loading the server costs more than they do.
 */
import assert from 'node:assert/strict';

import type { InteractiveSession } from '@/engine/InteractiveSession';
import type { SerializedCampaign } from '@/types/campaign/SerializedCampaign';
import type { IIntent } from '@/types/multiplayer/Protocol';

import { getOrCreateHostInstanceId } from '@/lib/campaign/authority/campaignHostInstance';
import {
  campaignLaunchHeadPorts,
  campaignStreamRef,
  resolveCampaignLaunchHead,
} from '@/lib/campaign/authority/campaignLaunchHead';
import { saveCampaignRecordThroughJournal } from '@/lib/campaign/authority/campaignRecordJournalSave';
import { readSharedRuleSource } from '@/lib/campaign/authority/sharedCampaignRules';
import { newContractRules } from '@/lib/campaign/contracts/contractCompletion';
import { SQLiteEventJournal } from '@/lib/events/journal/SQLiteEventJournal';
import { readCampaign } from '@/services/campaignPersistence/CampaignPersistenceService';
import { getSQLiteService } from '@/services/persistence/SQLiteService';
import { getPilotRepository } from '@/services/pilots/PilotRepository';
import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';
import { createHostCoopSession } from '@/types/campaign/CoopSession';
import { MissionStatus } from '@/types/campaign/enums/MissionStatus';
import { createContract, isContract } from '@/types/campaign/Mission';
import {
  GameEventType,
  GameSide,
} from '@/types/gameplay/GameSessionInterfaces';
import { REPLAY_FIDELITY_READER_MAX_VERSION } from '@/types/gameplay/ReplayFidelityVersion';
import { nowIso } from '@/types/multiplayer/Protocol';
import { getActivePhaseUnitId } from '@/utils/gameplay/gameSessionCore';
import { hexDistance } from '@/utils/gameplay/hexMath';
import { TURN_LIMIT_BY_DAMAGE } from '@/utils/gameplay/turnLimitOutcome';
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

// The campaign id seeds the enemy of every mission, so it is fixed here.
jest.mock('./coopMissionCreate.fixture', () => {
  const actual = jest.requireActual<
    typeof import('./coopMissionCreate.fixture')
  >('./coopMissionCreate.fixture');
  return {
    ...actual,
    seedCoopCampaign: (
      _id: string,
      options: Parameters<typeof actual.seedCoopCampaign>[1],
    ) => actual.seedCoopCampaign('coop-ten-missions', options),
  };
});

const mockDice = { seed: 1 };
const SESSION_ID = '00000000-0000-4000-8000-000000000001';

// The server seeds the enemy's choices from the match id, which comes from
// the session's: the create route's one random id is fixed here too.
jest.mock('node:crypto', () => {
  const actual =
    jest.requireActual<typeof import('node:crypto')>('node:crypto');
  return {
    ...actual,
    randomUUID: () =>
      new Error().stack?.includes('pages/api/multiplayer/matches')
        ? '00000000-0000-4000-8000-000000000001' // SESSION_ID
        : actual.randomUUID(),
  };
});

// Seeded dice instead of the server's private source, one fresh sequence per
// match host. With the fixed ids above, a fought mission ends the same way on
// every run.
jest.mock('../CryptoDiceRoller', () => {
  const { SeededDiceRoller } =
    jest.requireActual<typeof import('../RollCapture')>('../RollCapture');
  const { SeededRandom } = jest.requireActual<
    typeof import('@/simulation/core/SeededRandom')
  >('@/simulation/core/SeededRandom');
  return {
    CryptoDiceRoller: jest.fn(
      () => new SeededDiceRoller(new SeededRandom(mockDice.seed)),
    ),
  };
});

type Fixture = Awaited<ReturnType<typeof openRouteFixture>>;
type Player = 'host' | 'guest' | 'ally';

interface IMission {
  readonly name: string;
  /**
   * Fought to a one-turn limit, won by the side that did more damage, with
   * these dice. Without it the host concedes.
   */
  readonly fight?: { readonly dice: number; readonly winner: GameSide };
  /** The campaign host restarts before the launch. */
  readonly campaignRestart?: true;
  /** The same launch request is sent twice. */
  readonly repeatLaunch?: true;
  /** The launch request from before the last battle is sent again. */
  readonly staleLaunch?: true;
  /** A player drops: past the 60 s wait, or back before it is over. */
  readonly drop?: {
    readonly player: Exclude<Player, 'host'>;
    readonly back: 'after-takeover' | 'within-wait' | 'never';
  };
  /** The match server restarts in mid-battle. */
  readonly matchRestart?: true;
  /** The server stops between the battle's end and its count. */
  readonly stopBeforeCount?: true;
  /** The settlement is asked again: once, or three at a time. */
  readonly settleAgain?: 1 | 3;
  /** Concessions the host must refuse before the real one. */
  readonly refusedConcessions?: true;
}

const MISSIONS: readonly IMission[] = [
  { name: 'first contact', settleAgain: 1 },
  {
    name: 'guest drops, host takes over, guest returns',
    drop: { player: 'guest', back: 'after-takeover' },
  },
  { name: 'match server restart', matchRestart: true },
  {
    name: 'campaign restart and repeated launch',
    campaignRestart: true,
    repeatLaunch: true,
  },
  {
    name: 'ally drops for good, then match server restart',
    drop: { player: 'ally', back: 'never' },
    matchRestart: true,
  },
  {
    name: 'server stops before the count',
    stopBeforeCount: true,
    settleAgain: 3,
  },
  {
    name: 'stale launch, short drop, refused concessions',
    staleLaunch: true,
    drop: { player: 'ally', back: 'within-wait' },
    refusedConcessions: true,
  },
  {
    name: 'campaign restart, fought and lost on damage',
    campaignRestart: true,
    fight: { dice: 3, winner: GameSide.Opponent },
  },
  { name: 'settled three at a time', settleAgain: 3 },
  {
    name: 'fought and won on damage',
    fight: { dice: 32, winner: GameSide.Player },
    settleAgain: 1,
  },
];

const UNIT_OF: Record<Player, string> = {
  host: 'unit-host',
  guest: 'unit-guest',
  ally: 'unit-ally',
};
const PILOTS = Object.values(UNIT_OF).map((unit) => `pilot-${unit}`);

let fixture: Fixture;
let orders = 0;
let seats: ReturnType<typeof seating>;
/** The match ids of the missions counted so far, in order. */
const played: string[] = [];
const earned = new Map(PILOTS.map((id) => [id, 0]));
let revision: number;
let stale: ReturnType<typeof launchBody> | undefined;
const sockets = new Map<string, ReturnType<typeof newSocket>>();

const sessionEntry = () => {
  const entry = getCampaignHostRegistry().get(fixture.entry.matchId);
  assert.ok(entry);
  return entry;
};

function record(): SerializedCampaign {
  const stored = readCampaign(fixture.entry.campaignId);
  assert.ok(stored.kind === 'ok');
  return stored.record;
}

function contract() {
  const [, mission] = record().body.missions[0];
  assert.ok(isContract(mission));
  return mission;
}

const results = async () =>
  (await sessionEntry().host.getEventLog().getCampaignEvents(0)).flatMap(
    (event) => (event.type === 'BattleResultRecorded' ? [event.payload] : []),
  );

function launchRevision(): number {
  const head = resolveCampaignLaunchHead(
    campaignLaunchHeadPorts(),
    fixture.entry.campaignId,
  );
  assert.ok(head.kind === 'head');
  return head.revision;
}

/** The revisions of the campaign's journal stream, in order. */
function journalRevisions(): number[] {
  const { streamType, streamId } = campaignStreamRef(fixture.entry.campaignId);
  return getSQLiteService()
    .getDatabase()
    .prepare<[string, string], { stream_revision: number }>(
      `SELECT stream_revision FROM event_journal_events
       WHERE stream_type = ? AND stream_id = ? ORDER BY stream_revision`,
    )
    .all(streamType, streamId)
    .map((row) => row.stream_revision);
}

/** Seats, roles and who owns which unit, as the session holds them. */
function seating() {
  const entry = sessionEntry();
  return {
    participants: getSQLiteService()
      .getDatabase()
      .prepare(
        `SELECT * FROM campaign_session_participant
         WHERE campaign_id = ? ORDER BY participant_id`,
      )
      .all(entry.campaignId),
    host: entry.hostPlayerId,
    forces: entry.getParticipationRecords('mission-1'),
    units: entry.host.getState().forceUnits,
  };
}

/** Saves the campaign record through its journal, as the host does. */
async function saveRecord(body: SerializedCampaign['body']): Promise<void> {
  const stored = record();
  const saved = await sessionEntry().host.adoptSavedCheckpoint(() =>
    saveCampaignRecordThroughJournal(
      new SQLiteEventJournal(getSQLiteService().getDatabase(), nowIso),
      {
        purpose: 'checkpoint',
        envelope: { ...stored, body },
        baseVersion: stored.version,
        hostInstanceId: getOrCreateHostInstanceId(),
        occurredAt: nowIso(),
      },
    ),
  );
  assert.equal(saved.kind, 'ok');
}

/** The host's saved campaign, with a contract that runs to its end date. */
async function saveContract(): Promise<void> {
  const stored = record();
  const offer = createContract({
    id: 'mission-1',
    name: 'Garrison of Hesperus II',
    employerId: 'davion',
    targetId: 'liao',
    status: MissionStatus.ACTIVE,
    startDate: '3025-01-01T00:00:00.000Z',
    endDate: '3026-01-01T00:00:00.000Z',
  });
  await saveRecord({
    ...stored.body,
    // The dice of the fought missions are chosen for an enemy of 'Mechs.
    options: {
      ...stored.body.options,
      enemyMixedLances: 0,
      enemyVehicleLances: 0,
    },
    coopSession: createHostCoopSession('ROOM', fixture.entry.matchId),
    missions: [['mission-1', { ...offer, ...newContractRules(offer) }]],
  });
}

const playerId = (player: Player) => fixture[player].playerId;

const battle = (matchId: string) => {
  const host = getMatchHostRegistry().get(matchId);
  assert.ok(host);
  return host;
};
const session = (matchId: string) => battle(matchId).getSessionForTests();

function newSocket() {
  return { readyState: 1, send: () => undefined, close: () => undefined };
}

/** Join the battle the way a browser's socket does. */
async function join(matchId: string, player: Player): Promise<void> {
  const socket = newSocket();
  const id = playerId(player);
  assert.notEqual(await battle(matchId).admitSocket(socket, id), null);
  await battle(matchId).handleSessionJoin(
    socket,
    id,
    undefined,
    undefined,
    undefined,
    REPLAY_FIDELITY_READER_MAX_VERSION,
  );
  sockets.set(id, socket);
}

/** Waits until the match has worked through everything queued on it. */
const idle = (matchId: string) =>
  battle(matchId).sendReplay(newSocket(), Number.MAX_SAFE_INTEGER);

/** Send one order; the refusals it drew, none when it was obeyed. */
async function order(
  matchId: string,
  sender: string,
  intent: IIntent['intent'],
): Promise<string[]> {
  const replies = await battle(matchId).handleIntent(
    {
      kind: 'Intent',
      matchId,
      ts: nowIso(),
      playerId: sender,
      intentId: `ten-${(orders += 1)}`,
      intent,
    },
    `${sender}-connection`,
    sender,
  );
  return replies.flatMap((reply) =>
    reply.kind === 'Error' ? [`${reply.code}: ${reply.reason}`] : [],
  );
}

/**
 * The next step of the battle: the active player unit passes, or in the
 * weapon phase fires first; with no unit to order, the host ends the phase.
 * The server plays the enemy by itself.
 */
async function step(matchId: string, fire = false): Promise<void> {
  const current = session(matchId);
  const unitId = getActivePhaseUnitId(current);
  const unit = unitId ? current.currentState.units[unitId] : undefined;
  if (unitId && unit?.side === GameSide.Player) {
    const commander =
      unit.controllerPlayerId ??
      playerId(
        (Object.keys(UNIT_OF) as Player[]).find(
          (player) => UNIT_OF[player] === unitId,
        )!,
      );
    if (fire && current.currentState.phase === 'weapon_attack')
      await fireAll(matchId, commander, unitId);
    if (getActivePhaseUnitId(session(matchId)) !== unitId) return;
    expect(await order(matchId, commander, { kind: 'Pass', unitId })).toEqual(
      [],
    );
    return;
  }
  const winner = pendingInitiativeWinner(current);
  expect(
    await order(matchId, playerId('host'), {
      kind: 'AdvancePhase',
      ...(winner === 'player' ? { firstMover: winner } : {}),
    }),
  ).toEqual([]);
}

/** Every weapon that reaches, at the nearest standing enemy that allows it. */
async function fireAll(
  matchId: string,
  commander: string,
  unitId: string,
): Promise<void> {
  const host = battle(matchId) as unknown as {
    readonly session: InteractiveSession;
  };
  const { units } = session(matchId).currentState;
  const from = units[unitId].position;
  const enemies = Object.values(units)
    .filter((unit) => unit.side === GameSide.Opponent && !unit.destroyed)
    .map((unit) => ({ id: unit.id, range: hexDistance(from, unit.position) }))
    .sort((a, b) => a.range - b.range);
  for (const { id: targetId, range } of enemies) {
    const weaponIds = host.session
      .getUnitWeapons(unitId)
      .filter((weapon) => weapon.longRange >= range)
      .map((weapon) => weapon.id);
    if (weaponIds.length === 0) continue;
    const refused = await order(matchId, commander, {
      kind: 'Attack',
      attackerId: unitId,
      targetId,
      weaponIds,
    });
    if (refused.length === 0) return;
  }
}

/** Play on until the battle reaches another phase. */
async function nextPhase(matchId: string): Promise<void> {
  const phase = () => {
    const { turn, phase } = session(matchId).currentState;
    return `${turn}|${phase}`;
  };
  const before = phase();
  for (let left = 20; phase() === before; left -= 1) {
    assert.ok(left > 0, 'the phase never ended');
    await step(matchId);
  }
}

const controlChanges = async (matchId: string) =>
  (await fixture.store.getEvents(matchId))
    .filter((event) => event.type === GameEventType.UnitControlChanged)
    .map((event) => event.payload);

/** A player's socket drops; what follows depends on when they come back. */
async function dropPlayer(
  matchId: string,
  { player, back }: NonNullable<IMission['drop']>,
): Promise<void> {
  const unitId = UNIT_OF[player];
  const takeover = {
    unitId,
    ownerPlayerId: playerId(player),
    controllerPlayerId: playerId('host'),
    reason: 'owner-disconnected',
  };
  jest.useFakeTimers({
    doNotFake: ['Date', 'nextTick', 'queueMicrotask', 'setImmediate'],
  });
  battle(matchId).detachSocket(sockets.get(playerId(player))!);
  await idle(matchId);
  expect(battle(matchId).isPausedForReconnect()).toBe(true);
  jest.advanceTimersByTime(back === 'within-wait' ? 30_000 : 60_000);
  await idle(matchId);
  if (back === 'within-wait') {
    jest.useRealTimers();
    await join(matchId, player);
    await idle(matchId);
    expect(await controlChanges(matchId)).toEqual([]);
    expect(battle(matchId).isPausedForReconnect()).toBe(false);
    return;
  }
  jest.useRealTimers();
  expect(await controlChanges(matchId)).toEqual([
    expect.objectContaining(takeover),
  ]);
  expect(battle(matchId).isPausedForReconnect()).toBe(false);
  if (back === 'never') return;
  await join(matchId, player);
  await nextPhase(matchId);
  expect(await controlChanges(matchId)).toEqual([
    expect.objectContaining(takeover),
    expect.objectContaining({
      unitId,
      controllerPlayerId: playerId(player),
      reason: 'owner-returned',
    }),
  ]);
}

/** The match server dies and another recovers the same battle. */
async function restartMatchServer(matchId: string): Promise<void> {
  const before = session(matchId);
  const events = before.events.length;
  const controllers = Object.values(before.currentState.units).map(
    (unit) => unit.controllerPlayerId,
  );
  const close = jest
    .spyOn(fixture.store, 'closeMatch')
    .mockResolvedValue(undefined);
  await getMatchHostRegistry().closeMatch(matchId);
  close.mockRestore();
  _resetMatchHostRegistry();
  assert.ok(await getMatchHostRegistry().getOrCreate(matchId));
  expect(session(matchId).events).toHaveLength(events);
  expect(
    Object.values(session(matchId).currentState.units).map(
      (unit) => unit.controllerPlayerId,
    ),
  ).toEqual(controllers);
}

/** A new campaign host from the store; it waits for the GM's socket. */
async function restartCampaignHost(): Promise<void> {
  const before = sessionEntry();
  _resetCampaignHostRegistry();
  const after = await getCampaignHostRegistry().getOrCreate(
    fixture.entry.matchId,
  );
  assert.ok(after && after !== before);
  after.syncSession.noteGmConnected();
}

function launchBody(mission: IMission) {
  const request = missionRequest(sessionEntry());
  return {
    ...request,
    config: {
      ...request.config,
      contractId: 'mission-1',
      ...(mission.fight
        ? { turnLimit: 1, optionalRules: [TURN_LIMIT_BY_DAMAGE] }
        : {}),
    },
  };
}

/**
 * The campaign days that would heal and repair run in the host's browser, so
 * a fought battle is followed here by the same record save the contract uses:
 * every pilot is rested and every unit's damage is cleared.
 */
async function restAndRepair(): Promise<void> {
  const stored = record();
  const roster = stored.body.rosterProjection;
  assert.ok(roster);
  await saveRecord({
    ...stored.body,
    unitCombatStates: {},
    rosterProjection: {
      ...roster,
      units: roster.units.map((unit) => ({ ...unit, readiness: 'Ready' })),
      pilots: roster.pilots.map((pilot) => ({
        ...pilot,
        status: CampaignPilotStatus.Active,
        wounds: 0,
        recoveryTime: 0,
        injuries: [],
      })),
    },
  });
}

/** Plays one mission from its launch to its count; returns its match id. */
async function playMission(
  mission: IMission,
  stale: ReturnType<typeof launchBody> | undefined,
) {
  mockDice.seed = mission.fight?.dice ?? 1;
  if (mission.campaignRestart) await restartCampaignHost();
  if (mission.staleLaunch) {
    assert.ok(stale);
    const before = fixture.census();
    const refused = await post(stale, fixture.host);
    expect([refused.status, refused.body]).toEqual([
      409,
      expect.objectContaining({ error: 'COOP_MISSION_STALE_HEAD' }),
    ]);
    expect(fixture.census()).toEqual(before);
  }

  const request = launchBody(mission);
  const response = await post(request, fixture.host);
  assert.ok(
    response.status < 300,
    `${mission.name} ${JSON.stringify(response.body)}`,
  );
  const { matchId } = MissionReplySchema.parse(response.body);
  if (mission.repeatLaunch) {
    const before = fixture.census();
    const again = await post(request, fixture.host);
    assert.ok(again.status < 300, JSON.stringify(again.body));
    expect(MissionReplySchema.parse(again.body).matchId).toBe(matchId);
    expect(fixture.census()).toEqual(before);
  }

  // Everyone still there takes a seat; a player who left for good does not.
  const joinAll = async () => {
    const gone =
      mission.drop?.back === 'never' &&
      (await controlChanges(matchId)).length > 0
        ? mission.drop.player
        : undefined;
    for (const player of Object.keys(UNIT_OF) as Player[])
      if (player !== gone) await join(matchId, player);
  };
  await joinAll();
  // Some way into the battle before anything goes wrong.
  await step(matchId);
  await step(matchId);

  if (mission.drop) await dropPlayer(matchId, mission.drop);
  if (mission.matchRestart) {
    await restartMatchServer(matchId);
    await joinAll();
    await step(matchId);
  }

  if (mission.stopBeforeCount) {
    jest.spyOn(logger, 'error').mockImplementationOnce(() => undefined);
    jest
      .mocked(readCoopMissionOutcome)
      .mockRejectedValueOnce(new Error('the server stopped here'));
  }
  if (!mission.fight) {
    if (mission.refusedConcessions) {
      expect(
        await order(matchId, playerId('host'), {
          kind: 'Concede',
          side: GameSide.Opponent,
        }),
      ).not.toEqual([]);
      expect(
        await order(matchId, playerId('guest'), {
          kind: 'Concede',
          side: GameSide.Player,
        }),
      ).not.toEqual([]);
      expect((await fixture.store.getMatchMeta(matchId)).status).toBe('active');
    }
    expect(
      await order(matchId, playerId('host'), {
        kind: 'Concede',
        side: GameSide.Player,
      }),
    ).toEqual([]);
  } else {
    for (
      let left = 80;
      (await fixture.store.getMatchMeta(matchId)).status === 'active';
      left -= 1
    ) {
      assert.ok(left > 0, 'the battle never reached its turn limit');
      await step(matchId, true);
    }
    const ended = (await fixture.store.getEvents(matchId)).find(
      (event) => event.type === GameEventType.GameEnded,
    );
    expect(ended?.payload).toMatchObject({
      winner: mission.fight.winner,
      reason: 'turn_limit',
    });
  }
  expect((await fixture.store.getMatchMeta(matchId)).status).toBe('completed');

  if (mission.stopBeforeCount) {
    expect(record().body.processedBattleIds).not.toContain(matchId);
    await restartCampaignHost();
    expect(record().body.processedBattleIds).toContain(matchId);
  }
  if (mission.settleAgain) {
    const before = record();
    const revisions = journalRevisions();
    const meta = await fixture.store.getMatchMeta(matchId);
    expect(
      await Promise.all(
        Array.from({ length: mission.settleAgain }, () =>
          settleCoopMission(fixture.store, meta),
        ),
      ),
    ).toEqual(Array(mission.settleAgain).fill(true));
    expect(record()).toEqual(before);
    expect(journalRevisions()).toEqual(revisions);
  }
  return { matchId, request };
}

beforeAll(async () => {
  fixture = await openRouteFixture({ ally: true });
  expect(fixture.entry.matchId).toBe(SESSION_ID);
  await saveContract();
  const insert = getSQLiteService()
    .getDatabase()
    .prepare(
      `INSERT INTO pilots (id, name, type, status, gunnery, piloting, rank, created_at, updated_at)
       VALUES (?, ?, 'persistent', 'active', 4, 5, 'MechWarrior', ?, ?)`,
    );
  for (const pilotId of PILOTS)
    insert.run(pilotId, pilotId, nowIso(), nowIso());
  seats = seating();
  revision = launchRevision();
});

afterAll(async () => {
  await fixture.close();
  jest.restoreAllMocks();
});

it.each(MISSIONS.map((mission, index) => ({ ...mission, number: index + 1 })))(
  'counts mission $number, $name, exactly once',
  async ({ number, ...mission }) => {
    assert.equal(
      played.length,
      number - 1,
      'an earlier mission was not counted',
    );
    const { matchId, request } = await playMission(mission, stale);
    stale = request;
    played.push(matchId);
    if (mission.fight) await restAndRepair();
    const at = `after ${played.length}: ${mission.name}`;

    expect({ at, ids: record().body.processedBattleIds }).toEqual({
      at,
      ids: played,
    });
    const recorded = await results();
    expect(recorded.map(({ battleId }) => battleId)).toEqual(played);

    expect(launchRevision()).toBeGreaterThan(revision);
    revision = launchRevision();
    const revisions = journalRevisions();
    expect(revisions).toEqual(revisions.map((_, index) => index + 1));
    expect(revisions.at(-1)).toBe(revision);

    const { campaignId, matchId: sessionId } = fixture.entry;
    const source = readSharedRuleSource(getSQLiteService().getDatabase(), {
      campaignId,
      matchId: sessionId,
    });
    expect(source.journalState).toEqual(sessionEntry().host.getState());
    expect(source.record.body.processedBattleIds).toEqual(played);
    expect(seating()).toEqual(seats);

    for (const pilotId of PILOTS) {
      const row = recorded
        .at(-1)!
        .pilots.find((pilot) => pilot.pilotId === pilotId);
      assert.ok(row, `${at}: no experience recorded for ${pilotId}`);
      const before = recorded
        .slice(0, -1)
        .flatMap(({ pilots }) => pilots)
        .filter((pilot) => pilot.pilotId === pilotId)
        .at(-1)?.campaignXpEarned;
      const gained = row.campaignXpEarned - (before ?? 0);
      expect(gained).toBeGreaterThan(0);
      earned.set(pilotId, earned.get(pilotId)! + gained);
      const roster = record().body.rosterProjection?.pilots.find(
        (pilot) => pilot.pilotId === pilotId,
      );
      expect(roster?.campaignXpEarned).toBe(earned.get(pilotId));
      expect(roster?.campaignMissions).toBe(played.length);
      const vault = getPilotRepository().getById(pilotId);
      expect(vault?.battleRecords?.map((entry) => entry.matchId)).toEqual(
        played,
      );
      expect(vault?.career?.totalXpEarned).toBe(earned.get(pilotId));
    }

    expect(contract().status).toBe(MissionStatus.ACTIVE);
    expect(contract().lifecycle?.settlement).toBeUndefined();
    expect(
      contract().lifecycle?.results.map(({ matchId, result }) => ({
        matchId,
        result,
      })),
    ).toEqual(
      played.map((matchId, index) => ({
        matchId,
        result:
          MISSIONS[index].fight?.winner === GameSide.Player
            ? 'victory'
            : 'defeat',
      })),
    );
  },
);

it('has counted ten different missions', async () => {
  expect(new Set(played).size).toBe(10);
  expect(await results()).toHaveLength(10);
});
