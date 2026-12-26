import '@/lib/p2p/__tests__/battleMatchLog.test-helpers';
import { createHash } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import type { IMatchMeta } from '@/lib/multiplayer/server/IMatchStore';
import type { IFogFramePayload } from '@/types/gameplay/FogView';

import { InteractiveSession } from '@/engine/InteractiveSession';
import { addSpectatorSeat } from '@/lib/multiplayer/server/lobby/spectatorSeats';
import {
  _resetJournalMirrorFailuresForTests,
  _setCombatJournalAuthorityModeForTests,
  COMBAT_JOURNAL_AUTHORITY_MODE,
  getCombatJournalAuthorityMode,
} from '@/lib/multiplayer/server/matchJournalAuthority';
import { foldMatchSession } from '@/lib/multiplayer/server/MatchSessionProjector';
import { SeededDiceRoller } from '@/lib/multiplayer/server/RollCapture';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import {
  getUnitRepository,
  resetUnitRepository,
} from '@/services/units/UnitRepository';
import * as stayDown from '@/simulation/ai/AIStayDown';
import { SeededRandom } from '@/simulation/core/SeededRandom';
import { createEmptyCampaignState } from '@/types/campaign/CampaignSync';
import { FOG_FRAME_TYPE } from '@/types/gameplay/FogView';
import {
  GameEventType,
  GamePhase,
  GameSide,
  LockState,
  type IGameEvent,
} from '@/types/gameplay/GameSessionInterfaces';
import { DEFAULT_HOUSE_RULES_DRAFT } from '@/types/gameplay/HouseRules';
import { REPLAY_FIDELITY_READER_MAX_VERSION } from '@/types/gameplay/ReplayFidelityVersion';
import {
  IntentSchema,
  type IIntent,
  type IServerMessage,
} from '@/types/multiplayer/Protocol';
import {
  canAdvancePhase,
  getActivePhaseUnitId,
} from '@/utils/gameplay/gameSessionCore';
import { reviewHouseRules } from '@/utils/gameplay/houseRules';
import { pendingInitiativeWinner } from '@/utils/gameplay/turnSequence';

import atlas from '../../../../../../../public/data/units/battlemechs/2-star-league/standard/Atlas AS7-D.json';
import {
  getCampaignHostRegistry,
  _resetCampaignHostRegistry,
} from '../CampaignHostRegistry';
import * as coopOpponentDriver from '../CoopOpponentDriver';
import { CryptoDiceRoller } from '../CryptoDiceRoller';
import { DurableMatchStore } from '../DurableMatchStore';
import {
  _setDefaultMatchStoreForTests,
  _resetDefaultMatchStore,
} from '../getDefaultMatchStore';
import { consultMatchRecoveryJournalHead } from '../MatchRecoveryJournalHead';
import {
  buildMatchHostBootstrapFromMeta,
  recoverStoredMatchSession,
} from '../matchUnitBootstrap';
import { ServerMatchHost } from '../ServerMatchHost';
import * as hostDecision from '../ServerMatchHostDecision';
import {
  decideCommandBatch,
  digestCommandPostState,
} from '../ServerMatchHostDecision';
import * as journalAuthority from '../ServerMatchHostJournalAuthority';
import { commitJournalAuthorityCommand } from '../ServerMatchHostJournalAuthority';

// Jest's shared environment is jsdom; the production server never writes
// the browser match log. Only this unrelated browser persistence is inert.
jest.mock('@/lib/p2p/matchLogStorage', () => {
  const actual = jest.requireActual<typeof import('@/lib/p2p/matchLogStorage')>(
    '@/lib/p2p/matchLogStorage',
  );
  return {
    ...actual,
    matchLogStorage: {
      ...actual.matchLogStorage,
      appendEvent: jest.fn(async () => undefined),
    },
  };
});

// SWC exports are non-configurable getters. Copy the real exports so spies
// can observe/inject at the driver boundary without replacing its behavior.
jest.mock('@/simulation/ai/AIStayDown', () => ({
  __esModule: true,
  ...jest.requireActual<typeof import('@/simulation/ai/AIStayDown')>(
    '@/simulation/ai/AIStayDown',
  ),
}));

jest.mock('../CoopOpponentDriver', () => ({
  __esModule: true,
  ...jest.requireActual<typeof import('../CoopOpponentDriver')>(
    '../CoopOpponentDriver',
  ),
}));

jest.mock('../ServerMatchHostJournalAuthority', () => ({
  __esModule: true,
  ...jest.requireActual<typeof import('../ServerMatchHostJournalAuthority')>(
    '../ServerMatchHostJournalAuthority',
  ),
}));

jest.mock('../ServerMatchHostDecision', () => ({
  __esModule: true,
  ...jest.requireActual<typeof import('../ServerMatchHostDecision')>(
    '../ServerMatchHostDecision',
  ),
}));

const MATCH = 'coop-opponent-driver';
// Admission binds a linked battle to its campaign's reviewed rules
// (reviewedSharedRules); here, revision 1 committed the default draft.
const CAMPAIGN_RULES = reviewHouseRules({
  ...DEFAULT_HOUSE_RULES_DRAFT,
  revision: 1,
}).recorded;
const AT = '2026-09-28T00:00:00.000Z';
let dir: string;
let store: DurableMatchStore;
let host: ServerMatchHost | undefined;
/**
 * Release 4 (`turnSequence: 'alternating'`) is what admission records for a
 * new match. A legacy battle is the same host built without it: its opening
 * carries no turn sequence, and recovery reads the order from that opening.
 */
let sequenced = true;

function bounded<T>(signal: Promise<T>): Promise<T> {
  let timeout: ReturnType<typeof setTimeout>;
  return Promise.race([
    signal,
    new Promise<never>((_, reject) => {
      timeout = setTimeout(() => reject(new Error('signal timed out')), 5000);
    }),
  ]).finally(() => clearTimeout(timeout!));
}

/** The match has fog on, so what a seat is shown travels inside a frame. */
function eventsIn(event: unknown): readonly IGameEvent[] {
  const { type, payload } = event as { type: string; payload: unknown };
  return type === FOG_FRAME_TYPE
    ? ((payload as IFogFramePayload).events as readonly IGameEvent[])
    : [event as IGameEvent];
}

function socket() {
  const frames: IServerMessage[] = [];
  const moveLocksAtDelivery: string[][] = [];
  const listeners = new Set<(frame: IServerMessage) => void>();
  return {
    readyState: 1,
    send: (data: string) => {
      const frame = JSON.parse(data) as IServerMessage;
      if (frame.kind === 'Event') {
        for (const move of eventsIn(frame.event))
          if (isOpponentEvent(move, GameEventType.MovementDeclared))
            moveLocksAtDelivery.push(
              opponentLocks(host!.getSessionForTests().events)
                .filter((lock) => lock.turn === move.turn)
                .map((lock) => lock.id),
            );
      }
      frames.push(frame);
      listeners.forEach((listener) => listener(frame));
    },
    close: () => undefined,
    frames,
    moveLocksAtDelivery,
    onKind: (kind: IServerMessage['kind']) =>
      bounded(
        new Promise<IServerMessage>((resolve) => {
          const listener = (frame: IServerMessage) => {
            if (frame.kind !== kind) return;
            listeners.delete(listener);
            resolve(frame);
          };
          listeners.add(listener);
        }),
      ),
  };
}

async function fixture(
  enabled: boolean,
  scope: 'mission' | 'versus' | 'vessel' = 'mission',
  diceSeed = 1,
  options: { secondOpponent?: boolean; cryptoDice?: boolean } = {},
) {
  _setCombatJournalAuthorityModeForTests(enabled ? 'enabled' : 'off');
  const created = getUnitRepository().create({
    chassis: 'Atlas',
    variant: 'PAI',
    data: { ...atlas, id: 'ignored', variant: 'PAI' },
  });
  if (!created.success || !created.data)
    throw new Error('fixture unit creation failed');
  const unitRef = created.data.id;
  const meta: IMatchMeta = {
    matchId: MATCH,
    hostPlayerId: 'host',
    playerIds: ['host', 'guest'],
    sideAssignments: [
      { playerId: 'host', side: 'player' },
      { playerId: 'guest', side: 'player' },
    ],
    status: 'active',
    createdAt: AT,
    updatedAt: AT,
    config: {
      // On a map this small the sides start in sight of each other.
      mapRadius: 5,
      turnLimit: 5,
      fogOfWar: true,
      ...(scope === 'versus' ? {} : { houseRules: CAMPAIGN_RULES }),
    },
    unitBootstrap: [
      {
        unitId: 'player-a',
        unitRef,
        side: 'player',
        ownerPlayerId: 'host',
        startHex: { q: -2, r: 0 },
      },
      {
        unitId: 'player-b',
        unitRef,
        side: 'player',
        ownerPlayerId: 'guest',
        startHex: { q: -2, r: 1 },
      },
      {
        unitId: 'opponent',
        unitRef,
        side: 'opponent',
        startHex: { q: 2, r: 0 },
      },
      ...(options.secondOpponent
        ? [
            {
              unitId: 'opponent-2',
              unitRef,
              side: 'opponent' as const,
              startHex: { q: 2, r: 1 },
            },
          ]
        : []),
    ],
    ...(scope === 'mission'
      ? {
          coopMission: {
            campaignId: 'campaign',
            sessionId: 'campaign-vessel',
            missionId: 'mission',
            acceptedHead: {
              branchId: 'main',
              revision: 1,
              effectiveGeneration: 1,
            },
            requestFingerprint: 'fixture',
            deployingPlayerIds: ['host', 'guest'],
          },
        }
      : {}),
    ...(scope === 'vessel'
      ? {
          coopCampaign: {
            campaignId: 'campaign',
            state: {} as NonNullable<IMatchMeta['coopCampaign']>['state'],
          },
        }
      : {}),
  };
  await store.createMatch(meta);
  // cryptoDice: production admission passes no seed, so the host source is
  // a CryptoDiceRoller, as on every recovered host.
  const admitted = await buildMatchHostBootstrapFromMeta(meta, {
    diceSeed: options.cryptoDice ? undefined : diceSeed,
  });
  expect(admitted.sequencedTurns).toBe(true);
  const bootstrap = sequenced
    ? admitted
    : { ...admitted, sequencedTurns: undefined };
  const seed = store.seedJournalFromInitialEvents;
  let openingComplete!: () => void;
  const opening = new Promise<void>((resolve) => {
    openingComplete = resolve;
  });
  const seeded = jest
    .spyOn(store, 'seedJournalFromInitialEvents')
    .mockImplementation(async (...args) => {
      await seed(...args);
      openingComplete();
    });
  host = ServerMatchHost.create(MATCH, store, {
    ...bootstrap,
    random: new SeededRandom(9),
    randomSeed: 9,
  });
  await bounded(opening);
  seeded.mockRestore();
  const hostSocket = socket();
  const guestSocket = socket();
  expect(await host.admitSocket(hostSocket, 'host')).not.toBeNull();
  expect(await host.admitSocket(guestSocket, 'guest')).not.toBeNull();
  expect(host.isJournalAuthorityEnabled()).toBe(enabled);
  expect(Boolean(host.getSessionForTests().currentState.sequencedTurns)).toBe(
    sequenced,
  );
  return { host, hostSocket, guestSocket, bootstrap };
}

async function intentAs(
  playerId: string,
  payload: IIntent['intent'],
  id: string,
) {
  return host!.handleIntent(
    {
      kind: 'Intent',
      matchId: MATCH,
      ts: AT,
      playerId,
      intentId: id,
      intent: payload,
    },
    `${playerId}-connection`,
    playerId,
  );
}

async function intent(payload: IIntent['intent'], id: string) {
  return intentAs('host', payload, id);
}

const PILOT_OWNERS: Readonly<Record<string, string>> = {
  'player-a': 'host',
  'player-b': 'guest',
};

/**
 * Release 4: a phase advances only after every activation. Each pending
 * player activation passes through its owner's seat; the driver answers
 * each in the shared alternating order.
 */
async function passPlayerActivations(tag: string) {
  for (let step = 0; step < 8; step += 1) {
    const unitId = getActivePhaseUnitId(host!.getSessionForTests());
    if (unitId === null || !(unitId in PILOT_OWNERS)) return;
    const frames = await intentAs(
      PILOT_OWNERS[unitId],
      { kind: 'Pass', unitId },
      `${tag}-pass-${unitId}`,
    );
    expect(frames.filter((frame) => frame.kind === 'Error')).toEqual([]);
  }
  throw new Error('player activations did not settle');
}

/** Advance one phase; release 4 first spends the pending player activations. */
async function advance(id: string) {
  if (sequenced) await passPlayerActivations(id);
  return intent({ kind: 'AdvancePhase' }, id);
}

/** Events committed under the co-op opponent's internal command identity. */
async function opponentCommandEvents(from = 0) {
  return (await store.getEvents(MATCH, from)).filter((event) =>
    (event.payload as { intentId?: string }).intentId?.startsWith('coop-ai:'),
  );
}

async function playerMove() {
  const unit = host!.getSessionForTests().currentState.units['player-a'];
  return intent(
    {
      kind: 'Move',
      unitId: unit.id,
      to: unit.position,
      facing: unit.facing,
      movementType: 'stationary',
    },
    'player-move',
  );
}

function opponentLocks(events: readonly IGameEvent[]) {
  return events.filter(
    (event) =>
      event.type === GameEventType.MovementLocked &&
      (event.payload as { unitId?: string }).unitId === 'opponent',
  );
}

function kindsAfter(frames: readonly IServerMessage[], from: number) {
  return frames.slice(from).map((frame) => frame.kind);
}

const isOpponentEvent = (event: IGameEvent, type: GameEventType) =>
  event.type === type &&
  (event.payload as { unitId?: string }).unitId === 'opponent';

/**
 * Legacy: the opponent's movement plan never reaches a player before the
 * phase closes. Release 4: a visible opponent's committed move is public at
 * its own movement lock. Once committed, the live and replay streams both
 * deliver the visible move before that lock, in fold order. A declaration
 * without its matching lock would reveal a pending order.
 */
function assertHidden(frames: readonly IServerMessage[], turn?: number) {
  const live = frames.flatMap((frame) =>
    frame.kind === 'Event' ? eventsIn(frame.event) : [],
  );
  // A socket may request multiple complete replays. A lock in a second
  // replay cannot authorize a move that appeared in the first.
  const windows: IGameEvent[][] = [];
  for (const frame of frames) {
    if (frame.kind === 'ReplayStart') windows.push([]);
    if (frame.kind === 'ReplayChunk') {
      const window = windows.at(-1);
      if (!window) throw new Error('Replay chunk before start');
      window.push(...frame.events.flatMap(eventsIn));
    }
  }
  for (const stream of [live, ...windows]) {
    for (const [index, move] of stream.entries()) {
      if (
        !isOpponentEvent(move, GameEventType.MovementDeclared) ||
        (turn !== undefined && move.turn !== turn)
      )
        continue;
      expect(sequenced).toBe(true);
      const locks = opponentLocks(stream).filter(
        (lock) => lock.turn === move.turn,
      );
      expect(locks).toHaveLength(1);
      expect(stream.indexOf(locks[0])).toBeGreaterThan(index);
    }
  }
  expect(JSON.stringify(frames)).not.toContain('requestFingerprint');
}

/**
 * Live delivery never carries an opponent weapon or physical declaration
 * before its phase closes (an `AttacksRevealed` or the `PhaseChanged` out
 * of that phase, in the same turn), in either release. Returns how many
 * revealed opponent attack declarations the wire carried.
 */
function assertAttacksSealed(frames: readonly IServerMessage[]) {
  const closed = new Set<string>();
  const early: IGameEvent[] = [];
  let revealed = 0;
  for (const frame of frames) {
    if (frame.kind !== 'Event') continue;
    // One frame is one recorded step: the orders it opens come in it, ahead
    // of the event that closes their phase.
    const step = eventsIn(frame.event);
    for (const event of step) {
      if (event.type === GameEventType.AttacksRevealed)
        closed.add(`${event.turn}:${event.phase}`);
      if (event.type === GameEventType.PhaseChanged)
        closed.add(
          `${event.turn}:${(event.payload as { fromPhase?: string }).fromPhase}`,
        );
    }
    for (const event of step) {
      if (
        (event.type === GameEventType.AttackDeclared ||
          event.type === GameEventType.PhysicalAttackDeclared) &&
        declaringUnit(event) === 'opponent'
      ) {
        if (closed.has(`${event.turn}:${event.phase}`)) revealed += 1;
        else early.push(event);
      }
    }
  }
  expect(early).toEqual([]);
  return revealed;
}

function declaringUnit(event: IGameEvent) {
  const payload = event.payload as { attackerId?: string; unitId?: string };
  return event.actorId ?? payload.attackerId ?? payload.unitId;
}

/**
 * Test-only: script the host's private entropy. The host source stays the
 * real CryptoDiceRoller (production admission and every recovered host);
 * only its faces are named so committed rolls can be compared. The public
 * command-digest roller is a SeededDiceRoller and is not affected.
 */
function scriptHostDice(faces: readonly number[]) {
  let next = 0;
  return jest
    .spyOn(CryptoDiceRoller.prototype, 'd6')
    .mockImplementation(() => faces[next++ % faces.length]);
}

/**
 * Test-only: the fixture's opposing activations roll no dice, so inside the
 * real decide draw `count` dice through the scratch session's engine roller
 * (the callback every engine resolver receives), then run the real AI turn.
 * `refuseFirst` makes the first opponent decision fail after rolling, as an
 * engine rejection mid-resolution would.
 */
function probeOpponentDice(count: number, refuseFirst = false) {
  const actual = jest.requireActual<
    typeof import('../ServerMatchHostDecision')
  >('../ServerMatchHostDecision').decideCommandBatch;
  let refused = !refuseFirst;
  return jest
    .spyOn(hostDecision, 'decideCommandBatch')
    .mockImplementation((live, command, deps) =>
      typeof command !== 'function'
        ? actual(live, command, deps)
        : actual(
            live,
            (scratch) => {
              const roll = Reflect.get(scratch, 'd6Roller') as () => number;
              for (let i = 0; i < count; i += 1) roll();
              if (!refused) {
                refused = true;
                throw new Error('probe-refused-after-rolling');
              }
              command(scratch);
            },
            deps,
          ),
    );
}

/** The dice a command-digest seed would have produced (the public seed). */
function publicDigestDice(commandId: string, count: number) {
  const roller = new SeededDiceRoller(
    new SeededRandom(parseInt(commandId.slice(16, 24), 16)),
  );
  return Array.from({ length: count }, () => roller.d6());
}

async function opponentBatch() {
  const receipt = (await store.getLastCommandReceipt(MATCH))!;
  expect(receipt.commandId.startsWith('coop-ai:')).toBe(true);
  const events = (await store.getEvents(MATCH)).filter(
    (event) =>
      event.sequence >= receipt.firstRevision &&
      event.sequence <= receipt.lastRevision,
  );
  return {
    receipt,
    events,
    rolls: (events[0].payload as { rolls?: number[] }).rolls,
  };
}

/**
 * No socket frame carries the hidden opponent declaration (which holds the
 * batch's rolls), a refused decision's engine reason, or a dice seed.
 */
function assertPrivate(frames: readonly IServerMessage[]) {
  assertHidden(frames);
  const wire = JSON.stringify(frames);
  expect(wire).not.toContain('probe-refused-after-rolling');
  expect(wire).not.toContain('diceSeed');
}

async function coldReopen() {
  // A crash removes transports without executing the graceful durable close.
  const close = jest.spyOn(store, 'closeMatch').mockResolvedValue(undefined);
  await host!.closeMatch();
  close.mockRestore();
  store.close();
  resetUnitRepository();
  resetSQLiteService();
  getSQLiteService({ path: path.join(dir, 'campaign.db') }).initialize();
  store = new DurableMatchStore({
    path: path.join(dir, 'matches.db'),
    capabilityDb: () => getSQLiteService().getDatabase(),
  });
  _setDefaultMatchStoreForTests(store);
  // The same rebuild as MatchRecovery's registerRecoveredHost.
  const rebuilt = await recoverStoredMatchSession(
    foldMatchSession(MATCH, await store.getEvents(MATCH)),
    await store.getMatchMeta(MATCH),
  );
  host = await ServerMatchHost.recover(MATCH, store, rebuilt);
  await host.restorePersistedViewerDeliveries();
  const next = socket();
  expect(await host.admitSocket(next, 'host')).not.toBeNull();
  await host.resumePendingEventPublications();
  await host.handleSessionJoin(
    next,
    'host',
    undefined,
    undefined,
    undefined,
    REPLAY_FIDELITY_READER_MAX_VERSION,
  );
  return next;
}

async function openMatchStores() {
  dir = await mkdtemp(path.join(tmpdir(), 'pai-driver-'));
  resetSQLiteService();
  resetUnitRepository();
  getSQLiteService({ path: path.join(dir, 'campaign.db') }).initialize();
  _resetJournalMirrorFailuresForTests();
  store = new DurableMatchStore({
    path: path.join(dir, 'matches.db'),
    capabilityDb: () => getSQLiteService().getDatabase(),
  });
  _setDefaultMatchStoreForTests(store);
}

async function closeMatchStores() {
  await host?.closeMatch();
  host = undefined;
  store.close();
  _resetCampaignHostRegistry();
  _resetDefaultMatchStore();
  resetUnitRepository();
  resetSQLiteService();
  _setCombatJournalAuthorityModeForTests(null);
  _resetJournalMirrorFailuresForTests();
  jest.restoreAllMocks();
  await rm(dir, { recursive: true, force: true });
}

/** A match of its own for every case: nearly every case writes to it. */
function ownMatchPerCase() {
  beforeEach(openMatchStores);
  afterEach(closeMatchStores);
}

const RELEASES = [
  ['legacy', false],
  ['v4', true],
] as const;

/**
 * Which activations the driver is admitted to. Every case swaps in its own
 * session and stops the commit, so it writes nothing: the cases of one release
 * and authority read the same opened match.
 */
describe.each(RELEASES)('turn sequence %s', (_release, v4) => {
  describe.each([false, true])('CoopOpponentDriver authority=%s', (enabled) => {
    let input: Parameters<typeof coopOpponentDriver.driveCoopOpponent>[0];
    beforeAll(async () => {
      sequenced = v4;
      await openMatchStores();
      await fixture(enabled);
      const driver = jest
        .spyOn(coopOpponentDriver, 'driveCoopOpponent')
        .mockResolvedValue([]);
      await intent({ kind: 'AdvancePhase' }, 'start-movement');
      input = driver.mock.calls.at(-1)![0];
      driver.mockRestore();
    });
    afterEach(() => {
      jest.restoreAllMocks();
    });
    afterAll(async () => {
      await closeMatchStores();
      sequenced = true;
    });

    it.each(
      [
        GamePhase.Movement,
        GamePhase.WeaponAttack,
        GamePhase.PhysicalAttack,
      ].flatMap((phase) =>
        [GameSide.Player, GameSide.Opponent].flatMap((firstMover) =>
          ['eligible', 'ejected', 'destroyed'].map((playerStatus) => ({
            phase,
            firstMover,
            playerStatus,
          })),
        ),
      ),
    )(
      'only starts an opponent command: phase=$phase firstMover=$firstMover player=$playerStatus',
      async ({ phase, firstMover, playerStatus }) => {
        // The driver must be free to act, or a case that expects no command
        // would pass without reaching the side check.
        expect(input.current()).toBe(true);
        const ctx = input.context();
        const original = ctx.session.getSession();
        const { units } = original.currentState;
        // Release 4 admits a physical actor only beside an enemy; legacy
        // admits every operable unit. Place the opponent next to both pilots
        // so both releases exercise the same side check.
        const melee = sequenced && phase === GamePhase.PhysicalAttack;
        const at = (q: number, r: number) =>
          melee ? { position: { q, r } } : {};
        const session = {
          ...original,
          currentState: {
            ...original.currentState,
            phase,
            firstMover,
            units: {
              ...units,
              'player-a': {
                ...units['player-a'],
                ...at(0, 0),
                hasEjected: playerStatus === 'ejected',
                destroyed: playerStatus === 'destroyed',
              },
              'player-b': { ...units['player-b'], ...at(0, 1) },
              opponent: { ...units.opponent, ...at(1, 0) },
            },
          },
        };
        jest.spyOn(ctx.session, 'getSession').mockReturnValue(session);
        expect(getActivePhaseUnitId(session)).toBe(
          firstMover === GameSide.Opponent
            ? 'opponent'
            : playerStatus === 'eligible'
              ? 'player-a'
              : 'player-b',
        );
        // Observe admission to the command boundary: engine-side rejection of
        // a Player unit would otherwise hide a missing side check in the driver.
        const commit = jest
          .spyOn(journalAuthority, 'commitJournalAuthorityCommand')
          .mockResolvedValue({ messages: [], recovery: null });

        expect(await coopOpponentDriver.driveCoopOpponent(input)).toEqual([]);

        expect(commit).toHaveBeenCalledTimes(
          firstMover === GameSide.Opponent ? 1 : 0,
        );
        if (firstMover === GameSide.Opponent) {
          expect(commit).toHaveBeenCalledWith(
            expect.objectContaining({ matchId: MATCH, session: ctx.session }),
            expect.objectContaining({ playerId: 'server:coop-opponent' }),
            expect.any(Function),
          );
        }
      },
    );
  });
});

describe.each(RELEASES)('turn sequence %s', (_release, v4) => {
  ownMatchPerCase();
  beforeEach(() => {
    sequenced = v4;
  });
  afterEach(() => {
    sequenced = true;
  });
  describe.each([false, true])('CoopOpponentDriver authority=%s', (enabled) => {
    it('does not move the second opponent after a completed player ejects while a teammate is pending', async () => {
      await fixture(enabled, 'mission', 1, { secondOpponent: true });
      await intent({ kind: 'AdvancePhase' }, 'start-movement');
      await playerMove();
      expect(getActivePhaseUnitId(host!.getSessionForTests())).toBe('player-b');
      const result = await intent(
        { kind: 'Eject', unitId: 'player-a' },
        'eject-completed-player',
      );
      expect(result.filter((frame) => frame.kind === 'Error')).toEqual([]);
      const session = host!.getSessionForTests();
      expect(session.currentState.units['player-a'].hasEjected).toBe(true);
      expect(session.currentState.units['player-b'].lockState).toBe(
        LockState.Pending,
      );
      expect(session.currentState.units['opponent-2'].lockState).toBe(
        LockState.Pending,
      );
      expect(getActivePhaseUnitId(session)).toBe('player-b');
      expect(
        (await store.getEvents(MATCH))
          .filter((event) => event.type === GameEventType.MovementLocked)
          .map((event) => event.actorId),
      ).toEqual(['player-a', 'opponent']);
    });

    it('finishes the second opponent physical activation after the pending player acts following ejection', async () => {
      await fixture(enabled, 'mission', 1, { secondOpponent: true });
      const driver = jest.spyOn(coopOpponentDriver, 'driveCoopOpponent');
      for (let index = 0; index < 3; index += 1) {
        await advance(`physical-setup-${index}`);
      }
      expect(host!.getSessionForTests().currentState.phase).toBe(
        GamePhase.PhysicalAttack,
      );
      if (sequenced) {
        const entered = (await store.getEvents(MATCH)).findLast(
          (event) =>
            event.type === GameEventType.PhaseChanged &&
            (event.payload as { toPhase?: GamePhase }).toPhase ===
              GamePhase.PhysicalAttack,
        )!.sequence;
        // Release 4 admits a physical actor only beside an enemy. These
        // deployments are not adjacent: no unit holds the window, the driver
        // declares nothing, and the phase may close.
        const session = host!.getSessionForTests();
        expect(getActivePhaseUnitId(session)).toBeNull();
        expect(canAdvancePhase(session)).toBe(true);
        expect(
          (await opponentCommandEvents()).filter(
            (event) => event.sequence > entered,
          ),
        ).toEqual([]);
        expect(
          (await store.getEvents(MATCH)).filter(
            (event) => event.type === GameEventType.PhysicalAttackLocked,
          ),
        ).toEqual([]);
        return;
      }
      const input = driver.mock.calls.at(-1)![0];
      // Complete a no-attack activation through the real engine and journal.
      // The wire has no dedicated physical-pass intent.
      const complete = async (unitId: string, playerId: string) => {
        const ctx = input.context();
        const result = await commitJournalAuthorityCommand(
          ctx,
          { playerId, intentId: `complete-${unitId}` },
          (deps) =>
            decideCommandBatch(
              ctx.session,
              (scratch) => scratch.completePhysicalAttack(unitId),
              deps,
            ),
        );
        expect(
          result.messages.filter((frame) => frame.kind === 'Error'),
        ).toEqual([]);
        await coopOpponentDriver.driveCoopOpponent(input);
      };
      await complete('player-a', 'host');
      expect(
        host!.getSessionForTests().currentState.units.opponent.lockState,
      ).toBe(LockState.Locked);
      await intent(
        { kind: 'Eject', unitId: 'player-a' },
        'eject-after-physical',
      );
      await complete('player-b', 'guest');
      const session = host!.getSessionForTests();
      expect(session.currentState.units['player-b'].lockState).toBe(
        LockState.Locked,
      );
      expect(session.currentState.units['opponent-2'].lockState).toBe(
        LockState.Locked,
      );
      expect(getActivePhaseUnitId(session)).toBeNull();
      expect(canAdvancePhase(session)).toBe(true);
      expect(
        (await store.getEvents(MATCH))
          .filter((event) => event.type === GameEventType.PhysicalAttackLocked)
          .map((event) => event.actorId),
      ).toEqual(['player-a', 'opponent', 'player-b', 'opponent-2']);
    });

    it('leaves a broken-store non-mission join with only its Close and no pause', async () => {
      const { hostSocket, guestSocket } = await fixture(enabled, 'versus');
      const before = await store.getEvents(MATCH);
      const driver = jest.spyOn(coopOpponentDriver, 'driveCoopOpponent');
      jest
        .spyOn(store, 'getMatchMeta')
        .mockRejectedValue(new Error('broken membership store'));

      await host!.handleSessionJoin(
        hostSocket,
        'host',
        undefined,
        undefined,
        undefined,
        REPLAY_FIDELITY_READER_MAX_VERSION,
      );

      expect(hostSocket.frames).toEqual([
        expect.objectContaining({
          kind: 'Close',
          code: 'INTERNAL_ERROR',
          reason: 'membership verification unavailable',
        }),
      ]);
      expect(guestSocket.frames).toEqual([]);
      expect(host!.isPausedForReconnect()).toBe(false);
      expect(driver).not.toHaveBeenCalled();
      expect(await store.getEvents(MATCH)).toEqual(before);
    });

    it('does not trigger the driver after an unauthorized mission join', async () => {
      await fixture(enabled);
      const driver = jest.spyOn(coopOpponentDriver, 'driveCoopOpponent');
      const stranger = socket();
      const before = await store.getEvents(MATCH);

      await host!.handleSessionJoin(
        stranger,
        'stranger',
        undefined,
        undefined,
        undefined,
        REPLAY_FIDELITY_READER_MAX_VERSION,
      );

      expect(stranger.frames).toEqual([
        expect.objectContaining({ kind: 'Close', code: 'AUTH_REJECTED' }),
      ]);
      expect(driver).not.toHaveBeenCalled();
      expect(host!.isPausedForReconnect()).toBe(false);
      expect(await store.getEvents(MATCH)).toEqual(before);
    });

    it('does not trigger the driver when the joining socket closes during replay', async () => {
      const { hostSocket } = await fixture(enabled);
      const driver = jest.spyOn(coopOpponentDriver, 'driveCoopOpponent');
      const send = hostSocket.send;
      jest.spyOn(hostSocket, 'send').mockImplementation((data) => {
        send(data);
        if ((JSON.parse(data) as IServerMessage).kind === 'ReplayEnd')
          hostSocket.readyState = 3;
      });
      const before = await store.getEvents(MATCH);

      await host!.handleSessionJoin(
        hostSocket,
        'host',
        undefined,
        undefined,
        undefined,
        REPLAY_FIDELITY_READER_MAX_VERSION,
      );

      expect(hostSocket.readyState).toBe(3);
      expect(driver).not.toHaveBeenCalled();
      expect(host!.isPausedForReconnect()).toBe(false);
      expect(await store.getEvents(MATCH)).toEqual(before);
    });

    it('does not publish or latch pause when the engagement metadata read fails', async () => {
      const { hostSocket, guestSocket } = await fixture(enabled, 'versus');
      const before = await store.getEvents(MATCH);
      const run = coopOpponentDriver.driveCoopOpponent;
      const driver = jest
        .spyOn(coopOpponentDriver, 'driveCoopOpponent')
        .mockImplementation((input) => {
          // Inject after successful replay/admission, at the driver's own lookup.
          jest
            .spyOn(store, 'getMatchMeta')
            .mockRejectedValue(new Error('engagement lookup unavailable'));
          return run(input);
        });

      await host!.handleSessionJoin(
        hostSocket,
        'host',
        undefined,
        undefined,
        undefined,
        REPLAY_FIDELITY_READER_MAX_VERSION,
      );

      expect(driver).toHaveBeenCalledTimes(1);
      expect(hostSocket.frames.map((frame) => frame.kind)).toEqual([
        'ReplayStart',
        'ReplayChunk',
        'ReplayEnd',
      ]);
      expect(guestSocket.frames).toEqual([]);
      expect(host!.isPausedForReconnect()).toBe(false);
      expect(await store.getEvents(MATCH)).toEqual(before);
    });

    it('moves the opponent when the campaign session cannot be read once, and asks again', async () => {
      await fixture(enabled);
      await intent({ kind: 'AdvancePhase' }, 'start-movement');
      const read = store.getMatchMeta;
      let sessionReads = 0;
      jest.spyOn(store, 'getMatchMeta').mockImplementation(async (matchId) => {
        if (matchId === 'campaign-vessel' && ++sessionReads === 1)
          throw new Error('database is locked');
        return read(matchId);
      });

      const frames = await playerMove();

      expect(frames.filter((frame) => frame.kind === 'Error')).toEqual([]);
      expect(await opponentCommandEvents()).not.toEqual([]);
      expect(host!.isPausedForReconnect()).toBe(false);
      await advance('after-failed-read');
      expect(sessionReads).toBeGreaterThan(1);
    });

    it('advances player -> opponent -> player through the serialized host', async () => {
      const { hostSocket, guestSocket } = await fixture(enabled);
      const advance = await intent({ kind: 'AdvancePhase' }, 'start-movement');
      expect(advance.filter((frame) => frame.kind === 'Error')).toEqual([]);
      const before = host!.getSessionForTests().currentState;
      expect(before.phase).toBe(GamePhase.Movement);
      expect(before.firstMover).toBe(GameSide.Player);
      expect(before.units.opponent.lockState).toBe(LockState.Pending);
      const position = before.units['player-a'].position;
      const frames = await intent(
        {
          kind: 'Move',
          unitId: 'player-a',
          to: position,
          facing: 0,
          movementType: 'stationary',
        },
        'player-move',
      );
      expect(frames.filter((frame) => frame.kind === 'Error')).toEqual([]);
      const after = host!.getSessionForTests().currentState;
      expect(after.units['player-a'].lockState).toBe(LockState.Locked);
      expect(after.units.opponent.lockState).toBe(LockState.Locked);
      expect(after.units['player-b'].lockState).toBe(LockState.Pending);
      expect(after.activationIndex).toBe(2);
      const stored = await store.getEvents(MATCH);
      expect(
        stored.filter((event) => event.type === GameEventType.MovementLocked),
      ).toHaveLength(2);
      assertHidden(hostSocket.frames);
      assertHidden(guestSocket.frames);
      const receipt = await store.getLastCommandReceipt(MATCH);
      const base = stored.slice(0, receipt!.firstRevision);
      const branchId =
        store.readEffectiveHead({ streamType: 'match', streamId: MATCH })
          ?.branchId ?? 'main';
      const effectiveGeneration =
        store.readEffectiveHead({ streamType: 'match', streamId: MATCH })
          ?.effectiveGeneration ?? 1;
      const expectedId =
        'coop-ai:' +
        createHash('sha256')
          .update(
            JSON.stringify([
              MATCH,
              branchId,
              base.length,
              effectiveGeneration,
              'opponent',
            ]),
          )
          .digest('hex');
      expect(receipt!.commandId).toBe(expectedId);
      expect(receipt!.actorId).toBe('server:coop-opponent');
      const replayHash = digestCommandPostState(
        foldMatchSession(MATCH, stored),
      );
      expect(replayHash).toBe(
        digestCommandPostState(host!.getSessionForTests()),
      );
      const reopened = await coldReopen();
      expect(await store.getEvents(MATCH)).toEqual(stored);
      expect(digestCommandPostState(host!.getSessionForTests())).toBe(
        replayHash,
      );
      assertHidden(reopened.frames);
      if (process.env.PAI_EVIDENCE_DIR)
        await writeFile(
          path.join(process.env.PAI_EVIDENCE_DIR, `outcome-${enabled}.json`),
          JSON.stringify(
            {
              commandId: expectedId,
              receipt,
              events: stored,
              replayHash,
              hostFrames: hostSocket.frames,
              guestFrames: guestSocket.frames,
              reopenFrames: reopened.frames,
            },
            null,
            2,
          ),
        );
    });

    it('takes one opposing activation in each action phase and preserves the captured dice roller', async () => {
      // Seed 9: the players win initiative. Legacy: the loser moves first.
      // Release 4: the winning seat chooses, and here lets the opponent lead.
      const { hostSocket, guestSocket } = await fixture(enabled, 'mission', 9);
      if (sequenced) {
        const rolled = await intent({ kind: 'AdvancePhase' }, 'phase-0-roll');
        expect(rolled.filter((frame) => frame.kind === 'Error')).toEqual([]);
        expect(pendingInitiativeWinner(host!.getSessionForTests())).toBe(
          GameSide.Player,
        );
        expect(await opponentCommandEvents()).toEqual([]);
      }
      // Release 4 admits a physical actor only beside an enemy. These
      // deployments are not adjacent, so its physical phase has no actor and
      // the driver issues no command there.
      const expectedLocks = [
        GameEventType.MovementLocked,
        GameEventType.AttackLocked,
        ...(sequenced ? [] : [GameEventType.PhysicalAttackLocked]),
      ];
      for (let phase = 0; phase < 3; phase += 1) {
        const before = (await store.getEvents(MATCH)).length;
        const messages =
          sequenced && phase === 0
            ? await intent(
                { kind: 'AdvancePhase', firstMover: GameSide.Opponent },
                'phase-0',
              )
            : await advance(`phase-${phase}`);
        expect(messages.filter((frame) => frame.kind === 'Error')).toEqual([]);
        const events = await store.getEvents(MATCH, before);
        const lock = expectedLocks[phase];
        if (lock === undefined) {
          expect(host!.getSessionForTests().currentState.phase).toBe(
            GamePhase.PhysicalAttack,
          );
          expect(getActivePhaseUnitId(host!.getSessionForTests())).toBeNull();
          expect(await opponentCommandEvents(before)).toEqual([]);
          continue;
        }
        expect(
          events.filter(
            (event) => event.type === lock && event.actorId === 'opponent',
          ),
        ).toHaveLength(1);
        expect(host!.getSessionForTests().currentState.activationIndex).toBe(1);
      }
      // The opponent's shot stays sealed until its phase closes, in both
      // releases. Its target's seat then receives it, so the check is not
      // vacuous; the other seat's delivery follows the fog target rule.
      expect(assertAttacksSealed(hostSocket.frames)).toBeGreaterThan(0);
      assertAttacksSealed(guestSocket.frames);
      for (let phase = 3; phase < 6; phase += 1)
        await advance(`phase-${phase}`);
      const before = (await store.getEvents(MATCH)).length;
      await intent({ kind: 'AdvancePhase' }, 'next-initiative');
      const rollEvent = (await store.getEvents(MATCH, before)).find(
        (event) => event.type === GameEventType.InitiativeRolled,
      );
      expect(
        (rollEvent!.payload as { rolls: number[] }).rolls.length,
      ).toBeGreaterThanOrEqual(4);
    });

    it('reconstructs the same seeded decision when the process stops before the AI append', async () => {
      const { bootstrap } = await fixture(enabled);
      await intent({ kind: 'AdvancePhase' }, 'start-movement');
      const read = store.getCommandReceipt;
      let commandId = '';
      const interrupted = jest
        .spyOn(store, 'getCommandReceipt')
        .mockImplementation(async (matchId, id) => {
          if (id.startsWith('coop-ai:')) {
            commandId = id;
            throw new Error('injected-before-decision');
          }
          return read(matchId, id);
        });
      await playerMove();
      interrupted.mockRestore();
      expect(commandId.startsWith('coop-ai:')).toBe(true);
      const prefix = await store.getEvents(MATCH);
      const reference = InteractiveSession.fromHydratedSession(
        foldMatchSession(MATCH, prefix),
        {
          // The public decision seed: the digest's first word.
          random: new SeededRandom(parseInt(commandId.slice(8, 16), 16)),
          // Dice are the host's private source and cannot be rebuilt from the
          // digest; this activation draws none.
          d6Roller: () => {
            throw new Error('the reference activation rolls no dice');
          },
          playerUnits: bootstrap.playerUnits,
          opponentUnits: bootstrap.opponentUnits,
          suppressOutcomePublication: true,
        },
      );
      reference.runAITurn(GameSide.Opponent, 'opponent');
      await coldReopen();
      const guest = socket();
      await host!.admitSocket(guest, 'guest');
      await host!.handleSessionJoin(
        guest,
        'guest',
        undefined,
        undefined,
        undefined,
        REPLAY_FIDELITY_READER_MAX_VERSION,
      );
      const actual = (await store.getEvents(MATCH)).slice(prefix.length);
      const normalize = (events: readonly IGameEvent[]) =>
        events.map((event) => {
          const payload = { ...(event.payload as Record<string, unknown>) };
          delete payload.intentId;
          return {
            type: event.type,
            sequence: event.sequence,
            turn: event.turn,
            phase: event.phase,
            actorId: event.actorId,
            payload,
          };
        });
      expect(normalize(actual)).toEqual(
        normalize(reference.getSession().events.slice(prefix.length)),
      );
      expect((await store.getLastCommandReceipt(MATCH))!.commandId).toBe(
        commandId,
      );
      expect(digestCommandPostState(host!.getSessionForTests())).toBe(
        digestCommandPostState(reference.getSession()),
      );
      assertHidden(guest.frames);
    });

    describe('opponent dice come from the host', () => {
      // Distinct, non-repeating faces so every draw is attributable.
      const FACES = [1, 2, 3, 4, 5, 6, 6, 4, 2, 5, 3, 1, 2, 6, 3, 5, 4, 1];

      async function crypticMatch() {
        const sockets = await fixture(enabled, 'mission', 1, {
          cryptoDice: true,
        });
        const source = scriptHostDice(FACES);
        await intent({ kind: 'AdvancePhase' }, 'start-movement');
        const opening = source.mock.calls.length;
        expect(opening).toBeGreaterThanOrEqual(4);
        return { ...sockets, source, opening };
      }

      it('rolls from the private host source, never the public command digest', async () => {
        const { hostSocket, guestSocket, source, opening } =
          await crypticMatch();
        probeOpponentDice(3);
        expect(
          (await playerMove()).filter((frame) => frame.kind === 'Error'),
        ).toEqual([]);
        const { receipt, rolls } = await opponentBatch();
        expect(rolls).toEqual(FACES.slice(opening, opening + 3));
        expect(rolls).not.toEqual(publicDigestDice(receipt.commandId, 3));
        expect(source).toHaveBeenCalledTimes(opening + 3);
        assertPrivate(hostSocket.frames);
        assertPrivate(guestSocket.frames);
        if (process.env.PAI_EVIDENCE_DIR)
          await writeFile(
            path.join(
              process.env.PAI_EVIDENCE_DIR,
              `host-dice-${enabled}.json`,
            ),
            JSON.stringify(
              {
                source: 'CryptoDiceRoller (faces scripted by the test)',
                commandId: receipt.commandId,
                committedRolls: rolls,
                hostFacesConsumed: FACES.slice(opening, opening + 3),
                publicDigestDice: publicDigestDice(receipt.commandId, 3),
              },
              null,
              2,
            ),
          );
      });

      it('returns a refused decision’s dice to the host cursor, as for player commands', async () => {
        const { hostSocket, guestSocket, source, opening } =
          await crypticMatch();
        probeOpponentDice(3, true);
        const before = await store.getEvents(MATCH);
        await playerMove();
        const afterRefusal = await store.getEvents(MATCH);
        expect(
          afterRefusal.slice(before.length).map((event) => event.actorId),
        ).not.toContain('opponent');
        expect(source).toHaveBeenCalledTimes(opening + 3);
        // A seated join retries the opponent; it consumes the same dice.
        await host!.handleSessionJoin(
          hostSocket,
          'host',
          undefined,
          undefined,
          undefined,
          REPLAY_FIDELITY_READER_MAX_VERSION,
        );
        const { rolls } = await opponentBatch();
        expect(rolls).toEqual(FACES.slice(opening, opening + 3));
        expect(source).toHaveBeenCalledTimes(opening + 3);
        assertPrivate(hostSocket.frames);
        assertPrivate(guestSocket.frames);
      });

      it('rolls from the recovered host after a restart before the append', async () => {
        const { source, opening } = await crypticMatch();
        const read = store.getCommandReceipt;
        let commandId = '';
        const interrupted = jest
          .spyOn(store, 'getCommandReceipt')
          .mockImplementation(async (matchId, id) => {
            if (id.startsWith('coop-ai:')) {
              commandId = id;
              throw new Error('injected-before-decision');
            }
            return read(matchId, id);
          });
        await playerMove();
        interrupted.mockRestore();
        expect(source).toHaveBeenCalledTimes(opening);
        probeOpponentDice(3);
        const reopened = await coldReopen();
        const guest = socket();
        await host!.admitSocket(guest, 'guest');
        await host!.handleSessionJoin(
          guest,
          'guest',
          undefined,
          undefined,
          undefined,
          REPLAY_FIDELITY_READER_MAX_VERSION,
        );
        const { receipt, rolls } = await opponentBatch();
        // Same public identity; the dice are the recovered host's.
        expect(receipt.commandId).toBe(commandId);
        expect(rolls).toEqual(FACES.slice(opening, opening + 3));
        expect(rolls).not.toEqual(publicDigestDice(commandId, 3));
        const stored = await store.getEvents(MATCH);
        expect(digestCommandPostState(foldMatchSession(MATCH, stored))).toBe(
          digestCommandPostState(host!.getSessionForTests()),
        );
        assertPrivate(reopened.frames);
        assertPrivate(guest.frames);
      });

      it('resumes a committed batch after restart without rolling again', async () => {
        const { source, opening } = await crypticMatch();
        probeOpponentDice(3);
        const append = store.appendCommandBatch;
        const commits = jest
          .spyOn(store, 'appendCommandBatch')
          .mockImplementation(async (matchId, batch) => {
            const result = await append(matchId, batch);
            if (batch.commandId.startsWith('coop-ai:'))
              throw new Error('injected-after-persist');
            return result;
          });
        await playerMove();
        commits.mockRestore();
        const stored = await store.getEvents(MATCH);
        const { rolls } = await opponentBatch();
        expect(rolls).toEqual(FACES.slice(opening, opening + 3));
        const reopened = await coldReopen();
        expect(await store.getEvents(MATCH)).toEqual(stored);
        expect(source).toHaveBeenCalledTimes(opening + 3);
        assertPrivate(reopened.frames);
      });

      it('continues the seeded debug host cursor when the host is seeded', async () => {
        // Seed 1 lets the players move first (see the serialized-host test).
        await fixture(enabled, 'mission', 1);
        await intent({ kind: 'AdvancePhase' }, 'start-movement');
        const initiative = (await store.getEvents(MATCH)).find(
          (event) => event.type === GameEventType.InitiativeRolled,
        )!.payload as { rolls: number[] };
        probeOpponentDice(3);
        await playerMove();
        const { receipt, rolls } = await opponentBatch();
        const seeded = new SeededDiceRoller(new SeededRandom(1));
        const stream = Array.from({ length: initiative.rolls.length + 3 }, () =>
          seeded.d6(),
        );
        expect(stream.slice(0, initiative.rolls.length)).toEqual(
          initiative.rolls,
        );
        expect(rolls).toEqual(stream.slice(initiative.rolls.length));
        if (process.env.PAI_EVIDENCE_DIR)
          await writeFile(
            path.join(
              process.env.PAI_EVIDENCE_DIR,
              `seeded-host-dice-${enabled}.json`,
            ),
            JSON.stringify(
              {
                source: 'SeededDiceRoller(diceSeed 1), debug seeded host',
                commandId: receipt.commandId,
                committedRolls: rolls,
                hostCursorContinuation: stream.slice(initiative.rolls.length),
                publicDigestDice: publicDigestDice(receipt.commandId, 3),
              },
              null,
              2,
            ),
          );
      });

      it('refuses rather than rolling from a seed when the host offers no dice', async () => {
        const { hostSocket, source, opening } = await crypticMatch();
        probeOpponentDice(3);
        const actual = jest.requireActual<
          typeof import('../ServerMatchHostJournalAuthority')
        >('../ServerMatchHostJournalAuthority').commitJournalAuthorityCommand;
        jest
          .spyOn(journalAuthority, 'commitJournalAuthorityCommand')
          .mockImplementation((ctx, envelope, decide) =>
            actual(ctx, envelope, (deps) =>
              decide({ ...deps, d6Roller: undefined }),
            ),
          );
        const before = await store.getEvents(MATCH);
        await playerMove();
        const after = await store.getEvents(MATCH);
        expect(
          after.slice(before.length).map((event) => event.actorId),
        ).not.toContain('opponent');
        expect(source).toHaveBeenCalledTimes(opening);
        assertPrivate(hostSocket.frames);
      });
    });

    // No probe here: the prone opponent's own AI activation rolls its stand-up
    // PSR (2d6) through the engine roller that decide binds to the host capture.
    describe('a real opponent activation that rolls: prone stand-up', () => {
      // Faces 0-3 open turn 1 and 4-7 roll turn 2's initiative (the opponent
      // moves first); 8-9 are the opponent's stand-up dice (target number 5).
      const OPENING = [1, 2, 3, 4, 5, 6, 6, 4];
      const STANDS = [...OPENING, 2, 5, 3, 1];
      // A failed roll is a fall. Each d6 of the fall is the first of a pair:
      // the 1 lands the unit on its front, each two 4s hit the left torso, and
      // the last two keep the pilot unhurt. The opponent tries again while its
      // MP lasts (MovePathHandler.java:3037-3063).
      const TRIES = 2;
      const FALLS = [
        ...OPENING,
        ...Array.from({ length: TRIES }, () => [
          1,
          2,
          1,
          3,
          ...Array.from({ length: 6 }, () => [4, 3]).flat(),
        ]).flat(),
      ];
      const STOOD = [
        GameEventType.PSRTriggered,
        GameEventType.PSRResolved,
        GameEventType.UnitStood,
        GameEventType.MovementDeclared,
        GameEventType.MovementLocked,
      ];
      const FELL = Array.from({ length: TRIES }, (_, attempt) => [
        GameEventType.PSRTriggered,
        GameEventType.PSRResolved,
        GameEventType.MovementDeclared,
        // The last MP is spent: the move is over before the fall is told.
        ...(attempt === TRIES - 1 ? [GameEventType.MovementLocked] : []),
        GameEventType.UnitFell,
        GameEventType.DamageApplied,
        GameEventType.DamageApplied,
      ]).flat();

      async function guestMove() {
        const unit = host!.getSessionForTests().currentState.units['player-b'];
        return host!.handleIntent(
          {
            kind: 'Intent',
            matchId: MATCH,
            ts: AT,
            playerId: 'guest',
            intentId: 'guest-move',
            intent: {
              kind: 'Move',
              unitId: unit.id,
              to: unit.position,
              facing: unit.facing,
              movementType: 'stationary',
            },
          },
          'guest-connection',
          'guest',
        );
      }

      /**
       * Turn 1 leaves the opponent prone and stops before turn 2's initiative.
       * Test-only setup: no client may command the opponent unit, so its turn-1
       * activations are server-owned commands committed through the real engine
       * and journal: a go-prone, then (release 4, where the opponent holds a
       * weapon and physical slot instead of being locked at phase close) a pass.
       * None rolls dice, so the scripted faces stay aligned in both releases.
       */
      async function proneOpponent(faces: readonly number[]) {
        const sockets = await fixture(enabled, 'mission', 1, {
          cryptoDice: true,
        });
        const source = scriptHostDice(faces);
        // These tests are about the dice of getting up, so it wants to.
        jest.spyOn(stayDown, 'staysDown').mockReturnValue(false);
        // Faces 0-3 give the opponent initiative. Legacy: the players, as
        // losers, move first. Release 4: the real driver defers to them.
        await intent({ kind: 'AdvancePhase' }, 'start-movement');
        expect(host!.getSessionForTests().currentState.firstMover).toBe(
          GameSide.Player,
        );
        const driver = jest
          .spyOn(coopOpponentDriver, 'driveCoopOpponent')
          .mockResolvedValue([]);
        await playerMove();
        const input = driver.mock.calls.at(-1)![0];
        const serverOwned = async (
          intentId: string,
          command: (scratch: InteractiveSession) => void,
        ) => {
          const ctx = input.context();
          const result = await commitJournalAuthorityCommand(
            ctx,
            { playerId: 'server:coop-opponent', intentId },
            (deps) => decideCommandBatch(ctx.session, command, deps),
          );
          expect(result.messages.filter((m) => m.kind === 'Error')).toEqual([]);
        };
        expect(getActivePhaseUnitId(host!.getSessionForTests())).toBe(
          'opponent',
        );
        await serverOwned('setup-opponent-prone', (scratch) =>
          scratch.goProne('opponent'),
        );
        expect((await guestMove()).filter((m) => m.kind === 'Error')).toEqual(
          [],
        );
        for (let step = 1; step <= 5; step += 1) {
          const tag = `turn-one-${step}`;
          for (let slot = 0; sequenced && slot < 8; slot += 1) {
            const unitId = getActivePhaseUnitId(host!.getSessionForTests());
            if (unitId === null) break;
            if (unitId in PILOT_OWNERS) await passPlayerActivations(tag);
            else
              await serverOwned(`${tag}-opponent-pass-${slot}`, (scratch) =>
                scratch.passActivation(unitId),
              );
          }
          await intent({ kind: 'AdvancePhase' }, tag);
        }
        driver.mockRestore();
        const state = host!.getSessionForTests().currentState;
        expect([state.turn, state.phase, state.units.opponent.prone]).toEqual([
          2,
          GamePhase.Initiative,
          true,
        ]);
        expect(source).toHaveBeenCalledTimes(4);
        return { ...sockets, source };
      }

      /**
       * Turn 2: the host's initiative (faces 4-7: the players win), then the
       * opponent stands as first mover. Legacy: the loser leads. Release 4:
       * the winning seat chooses, here letting the opponent lead.
       */
      async function turnTwo() {
        const frames = [
          ...(await intent({ kind: 'AdvancePhase' }, 'turn-two')),
        ];
        const initiative = (await store.getEvents(MATCH))
          .filter((event) => event.type === GameEventType.InitiativeRolled)
          .at(-1)!;
        expect((initiative.payload as { rolls: number[] }).rolls).toEqual(
          OPENING.slice(4, 8),
        );
        if (sequenced) {
          expect(pendingInitiativeWinner(host!.getSessionForTests())).toBe(
            GameSide.Player,
          );
          frames.push(
            ...(await intent(
              { kind: 'AdvancePhase', firstMover: GameSide.Opponent },
              'turn-two-order',
            )),
          );
        }
        expect(host!.getSessionForTests().currentState.firstMover).toBe(
          GameSide.Opponent,
        );
        return frames;
      }

      /** Opponent events a socket received, as sent. */
      function wireOpponentEvents(frames: readonly IServerMessage[]) {
        return frames.flatMap((frame) =>
          (frame.kind === 'Event'
            ? [frame.event as IGameEvent]
            : frame.kind === 'ReplayChunk'
              ? (frame.events as IGameEvent[])
              : []
          ).filter((event) => event.actorId === 'opponent'),
        );
      }

      /**
       * The wire never carries a seed, a refusal reason or the opponent's
       * unrevealed turn-2 declaration (turn 1's was revealed when movement
       * ended; release 4 reveals a visible move at its lock), and any
       * opponent event it carries is the committed one.
       */
      async function assertWire(frames: readonly IServerMessage[]) {
        const wire = JSON.stringify(frames);
        expect(wire).not.toContain('diceSeed');
        expect(wire).not.toContain('injected-');
        assertHidden(frames, 2);
        const stored = new Map(
          (await store.getEvents(MATCH)).map((event) => [event.id, event]),
        );
        for (const event of wireOpponentEvents(frames))
          expect(event.payload).toEqual(stored.get(event.id)?.payload);
      }

      it.each([
        ['stands', STANDS, true],
        ['stays prone', FALLS, false],
      ] as const)(
        'the opponent %s on the private host dice, not the public digest',
        async (_label, faces, passed) => {
          const { hostSocket, guestSocket, source } =
            await proneOpponent(faces);
          await turnTwo();
          const { receipt, events, rolls } = await opponentBatch();
          const dice = passed ? faces.slice(8, 10) : faces.slice(8);
          expect(receipt.actorId).toBe('server:coop-opponent');
          expect(rolls).toEqual(dice);
          expect(source).toHaveBeenCalledTimes(8 + dice.length);
          const digestDice = publicDigestDice(receipt.commandId, 2);
          expect(dice.slice(0, 2)).not.toEqual(digestDice);
          // Anyone could compute these from the public command id; they would
          // stand, so the prone case is decided by the private dice alone.
          expect(digestDice[0] + digestDice[1]).toBeGreaterThanOrEqual(5);
          expect(events.map((event) => event.type)).toEqual(
            passed ? STOOD : FELL,
          );
          expect(events.every((event) => event.actorId === 'opponent')).toBe(
            true,
          );
          expect(events[0].payload).toEqual(
            expect.objectContaining({
              unitId: 'opponent',
              reasonCode: 'standing_up',
              rolls: dice,
              intentId: receipt.commandId,
            }),
          );
          expect(events[1].payload).toEqual(
            expect.objectContaining({
              unitId: 'opponent',
              roll: dice[0] + dice[1],
              targetNumber: 5,
              passed,
            }),
          );
          expect(
            host!.getSessionForTests().currentState.units.opponent.prone,
          ).toBe(!passed);
          await assertWire(hostSocket.frames);
          await assertWire(guestSocket.frames);
          if (process.env.REAL_OPPONENT_EVIDENCE_DIR)
            await writeFile(
              path.join(
                process.env.REAL_OPPONENT_EVIDENCE_DIR,
                `standup-${_label.replace(' ', '-')}-${enabled}.json`,
              ),
              JSON.stringify(
                {
                  source: 'CryptoDiceRoller (faces scripted by the test)',
                  commandId: receipt.commandId,
                  receipt,
                  committedRolls: rolls,
                  hostFacesConsumed: dice,
                  hostDrawsTotal: source.mock.calls.length,
                  publicDigestDice: digestDice,
                  publicDigestOutcome:
                    digestDice[0] + digestDice[1] >= 5 ? 'stands' : 'prone',
                  batch: events,
                  wireOpponentEvents: {
                    host: wireOpponentEvents(hostSocket.frames),
                    guest: wireOpponentEvents(guestSocket.frames),
                  },
                },
                null,
                2,
              ),
            );
        },
      );

      it('stands on the recovered host dice after a restart before the append', async () => {
        const { source } = await proneOpponent(STANDS);
        const read = store.getCommandReceipt;
        let commandId = '';
        const interrupted = jest
          .spyOn(store, 'getCommandReceipt')
          .mockImplementation(async (matchId, id) => {
            if (id.startsWith('coop-ai:')) {
              commandId = id;
              throw new Error('injected-before-decision');
            }
            return read(matchId, id);
          });
        await turnTwo();
        interrupted.mockRestore();
        expect(commandId.startsWith('coop-ai:')).toBe(true);
        expect(source).toHaveBeenCalledTimes(8);
        expect(
          host!.getSessionForTests().currentState.units.opponent.prone,
        ).toBe(true);
        const reopened = await coldReopen();
        expect(source).toHaveBeenCalledTimes(8);
        const guest = socket();
        await host!.admitSocket(guest, 'guest');
        await host!.handleSessionJoin(
          guest,
          'guest',
          undefined,
          undefined,
          undefined,
          REPLAY_FIDELITY_READER_MAX_VERSION,
        );
        const { receipt, events, rolls } = await opponentBatch();
        expect(receipt.commandId).toBe(commandId);
        expect(rolls).toEqual(STANDS.slice(8, 10));
        expect(events.map((event) => event.type)).toEqual(STOOD);
        expect(source).toHaveBeenCalledTimes(10);
        const stored = await store.getEvents(MATCH);
        expect(digestCommandPostState(foldMatchSession(MATCH, stored))).toBe(
          digestCommandPostState(host!.getSessionForTests()),
        );
        expect(
          host!.getSessionForTests().currentState.units.opponent.prone,
        ).toBe(false);
        await assertWire(reopened.frames);
        await assertWire(guest.frames);
      });

      it('resumes a committed stand-up after restart without rolling again', async () => {
        const { source } = await proneOpponent(STANDS);
        const append = store.appendCommandBatch;
        const commits = jest
          .spyOn(store, 'appendCommandBatch')
          .mockImplementation(async (matchId, batch) => {
            const result = await append(matchId, batch);
            if (batch.commandId.startsWith('coop-ai:'))
              throw new Error('injected-after-persist');
            return result;
          });
        await turnTwo();
        commits.mockRestore();
        const stored = await store.getEvents(MATCH);
        const { events, rolls } = await opponentBatch();
        expect(rolls).toEqual(STANDS.slice(8, 10));
        expect(events.map((event) => event.type)).toEqual(STOOD);
        expect(source).toHaveBeenCalledTimes(10);
        const reopened = await coldReopen();
        expect(await store.getEvents(MATCH)).toEqual(stored);
        expect(source).toHaveBeenCalledTimes(10);
        const live = host!.getSessionForTests();
        expect(live.currentState.units.opponent.prone).toBe(false);
        expect(digestCommandPostState(live)).toBe(
          digestCommandPostState(foldMatchSession(MATCH, stored)),
        );
        await assertWire(reopened.frames);
      });
    });

    it('ignores duplicate state signals and redelivery', async () => {
      const { hostSocket } = await fixture(enabled);
      await intent({ kind: 'AdvancePhase' }, 'start-movement');
      await playerMove();
      const events = await store.getEvents(MATCH);
      expect(opponentLocks(events)).toHaveLength(1);
      await Promise.all([
        host!.handleSessionJoin(
          hostSocket,
          'host',
          undefined,
          undefined,
          undefined,
          REPLAY_FIDELITY_READER_MAX_VERSION,
        ),
        host!.handleSessionJoin(
          hostSocket,
          'host',
          undefined,
          undefined,
          undefined,
          REPLAY_FIDELITY_READER_MAX_VERSION,
        ),
        playerMove(),
      ]);
      expect(await store.getEvents(MATCH)).toEqual(events);
      assertHidden(hostSocket.frames);
    });

    it('resumes a persisted-before-broadcast batch on cold reopen without executing it twice', async () => {
      await fixture(enabled);
      await intent({ kind: 'AdvancePhase' }, 'start-movement');
      const append = store.appendCommandBatch;
      const commits = jest
        .spyOn(store, 'appendCommandBatch')
        .mockImplementation(async (matchId, batch) => {
          const result = await append(matchId, batch);
          if (batch.commandId.startsWith('coop-ai:'))
            throw new Error('injected-after-persist');
          return result;
        });
      await playerMove();
      commits.mockRestore();
      const events = await store.getEvents(MATCH);
      expect(opponentLocks(events)).toHaveLength(1);
      expect(
        (await store.listPendingPublications(MATCH)).length,
      ).toBeGreaterThan(0);
      const reopened = await coldReopen();
      expect(await store.getEvents(MATCH)).toEqual(events);
      expect(await store.listPendingPublications(MATCH)).toEqual([]);
      assertHidden(reopened.frames);
    });

    it('stops advancement after an opponent batch storage failure', async () => {
      const { hostSocket } = await fixture(enabled);
      await intent({ kind: 'AdvancePhase' }, 'start-movement');
      const append = store.appendCommandBatch;
      const commits = jest
        .spyOn(store, 'appendCommandBatch')
        .mockImplementation(async (matchId, batch) => {
          if (batch.commandId.startsWith('coop-ai:'))
            throw new Error('injected-store-failure');
          return append(matchId, batch);
        });
      const frames = await playerMove();
      expect(
        frames.some(
          (frame) => frame.kind === 'Error' && frame.code === 'STORE_FAILURE',
        ),
      ).toBe(true);
      const events = await store.getEvents(MATCH);
      expect(opponentLocks(events)).toEqual([]);
      expect(
        host!.getSessionForTests().currentState.units.opponent.lockState,
      ).toBe(LockState.Pending);
      expect(host!.isPausedForReconnect()).toBe(true);
      assertHidden(hostSocket.frames);
    });

    describe('M-H3 opponent fault pause and exit', () => {
      function failOpponentBatches() {
        const append = store.appendCommandBatch;
        return jest
          .spyOn(store, 'appendCommandBatch')
          .mockImplementation(async (matchId, batch) => {
            if (batch.commandId.startsWith('coop-ai:'))
              throw new Error('injected-store-failure');
            return append(matchId, batch);
          });
      }

      async function faulted() {
        const sockets = await fixture(enabled);
        await intent({ kind: 'AdvancePhase' }, 'start-movement');
        const commits = failOpponentBatches();
        await playerMove();
        expect(opponentLocks(await store.getEvents(MATCH))).toEqual([]);
        expect(host!.isPausedForReconnect()).toBe(true);
        return { ...sockets, commits };
      }

      it('announces the fault to every seated socket without a grace', async () => {
        const { hostSocket, guestSocket } = await faulted();
        for (const sock of [hostSocket, guestSocket]) {
          const paused = sock.frames.filter(
            (frame) => frame.kind === 'MatchPaused',
          );
          expect(paused).toEqual([
            {
              kind: 'MatchPaused',
              matchId: MATCH,
              ts: expect.any(String),
              reason: 'opponent-fault',
              pendingSlots: [],
            },
          ]);
        }
      });

      it('refuses player commands during the fault with the fault reason', async () => {
        await faulted();
        const events = await store.getEvents(MATCH);
        expect(await intent({ kind: 'AdvancePhase' }, 'during-fault')).toEqual([
          expect.objectContaining({
            kind: 'Error',
            code: 'MATCH_PAUSED',
            reason: 'Match is paused.',
          }),
        ]);
        expect(await store.getEvents(MATCH)).toEqual(events);
      });

      it('seated rejoin retries the opponent once and resumes', async () => {
        const { hostSocket, guestSocket, commits } = await faulted();
        commits.mockRestore();
        const from = guestSocket.frames.length;
        await host!.handleSessionJoin(
          hostSocket,
          'host',
          undefined,
          undefined,
          undefined,
          REPLAY_FIDELITY_READER_MAX_VERSION,
        );
        expect(opponentLocks(await store.getEvents(MATCH))).toHaveLength(1);
        expect(host!.isPausedForReconnect()).toBe(false);
        expect(kindsAfter(guestSocket.frames, from)).toContain('MatchResumed');
        const events = await store.getEvents(MATCH);
        await host!.handleSessionJoin(
          guestSocket,
          'guest',
          undefined,
          undefined,
          undefined,
          REPLAY_FIDELITY_READER_MAX_VERSION,
        );
        expect(await store.getEvents(MATCH)).toEqual(events);
        assertHidden(hostSocket.frames);
      });

      it('a rejoin while the failure persists pauses again with the fault', async () => {
        const { hostSocket, guestSocket } = await faulted();
        const events = await store.getEvents(MATCH);
        const from = guestSocket.frames.length;
        await host!.handleSessionJoin(
          hostSocket,
          'host',
          undefined,
          undefined,
          undefined,
          REPLAY_FIDELITY_READER_MAX_VERSION,
        );
        expect(await store.getEvents(MATCH)).toEqual(events);
        expect(host!.isPausedForReconnect()).toBe(true);
        const after = guestSocket.frames.slice(from);
        expect(after.map((frame) => frame.kind)).not.toContain('MatchResumed');
        expect(after).toContainEqual(
          expect.objectContaining({
            kind: 'MatchPaused',
            reason: 'opponent-fault',
          }),
        );
      });

      it('a spectator join leaves the fault latched and receives the snapshot', async () => {
        const { commits } = await faulted();
        commits.mockRestore();
        await store.updateMatchMeta(MATCH, {
          seats: addSpectatorSeat([], {
            playerId: 'watcher',
            displayName: 'Watcher',
          }),
        });
        const watcher = socket();
        expect(await host!.admitSocket(watcher, 'watcher')).not.toBeNull();
        await host!.handleSessionJoin(
          watcher,
          'watcher',
          undefined,
          undefined,
          undefined,
          REPLAY_FIDELITY_READER_MAX_VERSION,
        );
        expect(opponentLocks(await store.getEvents(MATCH))).toEqual([]);
        expect(host!.isPausedForReconnect()).toBe(true);
        expect(watcher.frames).toContainEqual(
          expect.objectContaining({
            kind: 'MatchPaused',
            reason: 'opponent-fault',
            pendingSlots: [],
          }),
        );
        expect(watcher.frames.map((frame) => frame.kind)).not.toContain(
          'MatchResumed',
        );
      });

      it('a host forfeit ends the faulted match and resumes the surface', async () => {
        const { guestSocket } = await faulted();
        const from = guestSocket.frames.length;
        await intent({ kind: 'ForfeitMatch' }, 'forfeit-fault');
        const events = await store.getEvents(MATCH);
        expect(events.some((e) => e.type === GameEventType.GameEnded)).toBe(
          true,
        );
        expect(kindsAfter(guestSocket.frames, from)).toContain('MatchResumed');
        expect(host!.isPausedForReconnect()).toBe(false);
      });
    });

    describe('M-H3 GM-absent pause', () => {
      async function withGm() {
        const entry = await getCampaignHostRegistry().register(
          'campaign-vessel',
          {
            campaignId: 'campaign',
            hostPlayerId: 'host',
            roomCode: 'ABC234',
            state: createEmptyCampaignState('campaign'),
          },
        );
        entry.syncSession.noteGmConnected();
        const sockets = await fixture(enabled);
        await intent({ kind: 'AdvancePhase' }, 'start-movement');
        return { entry, ...sockets };
      }

      it('announces GM absence and resumes when the GM returns', async () => {
        const { entry, guestSocket } = await withGm();
        const from = guestSocket.frames.length;
        entry.syncSession.noteGmDisconnected();
        expect(guestSocket.frames.slice(from)).toEqual([
          {
            kind: 'MatchPaused',
            matchId: MATCH,
            ts: expect.any(String),
            reason: 'gm-absent',
            pendingSlots: [],
          },
        ]);
        expect(await intent({ kind: 'AdvancePhase' }, 'gm-away')).toEqual([
          expect.objectContaining({
            code: 'MATCH_PAUSED',
            reason: 'Match is paused.',
          }),
        ]);
        entry.syncSession.noteGmConnected();
        expect(
          kindsAfter(guestSocket.frames, from).filter(
            (kind) => kind === 'MatchPaused' || kind === 'MatchResumed',
          ),
        ).toEqual(['MatchPaused', 'MatchResumed']);
      });

      it('a peer rejoin while the GM is away keeps the match paused for the GM', async () => {
        const { entry, hostSocket, guestSocket } = await withGm();
        entry.syncSession.noteGmDisconnected();
        const dropped = hostSocket.onKind('MatchPaused');
        host!.detachSocket(guestSocket);
        expect(await dropped).toMatchObject({
          reason: 'gm-absent',
          pendingSlots: [expect.any(String)],
        });
        const from = hostSocket.frames.length;
        const back = socket();
        expect(await host!.admitSocket(back, 'guest')).not.toBeNull();
        await host!.handleSessionJoin(
          back,
          'guest',
          undefined,
          undefined,
          undefined,
          REPLAY_FIDELITY_READER_MAX_VERSION,
        );
        const after = hostSocket.frames.slice(from);
        expect(after.map((frame) => frame.kind)).not.toContain('MatchResumed');
        expect(after).toContainEqual(
          expect.objectContaining({
            kind: 'MatchPaused',
            reason: 'gm-absent',
            pendingSlots: [],
          }),
        );
        expect(host!.isPausedForReconnect()).toBe(true);
      });

      it('a joiner after restart learns the GM is away', async () => {
        const { entry } = await withGm();
        entry.syncSession.noteGmDisconnected();
        const next = await coldReopen();
        expect(next.frames).toContainEqual(
          expect.objectContaining({ kind: 'MatchPaused', reason: 'gm-absent' }),
        );
        expect(host!.isPausedForReconnect()).toBe(true);
      });
    });

    it.each(['branchId', 'effectiveGeneration'] as const)(
      'refuses work invalidated by a stale %s',
      async (field) => {
        await fixture(enabled);
        await intent({ kind: 'AdvancePhase' }, 'start-movement');
        const read = store.getCommandReceipt;
        let signalled = false;
        const head = store.readEffectiveHead;
        jest
          .spyOn(store, 'getCommandReceipt')
          .mockImplementation(async (matchId, commandId) => {
            const result = await read(matchId, commandId);
            if (commandId.startsWith('coop-ai:')) {
              signalled = true;
              jest
                .spyOn(store, 'readEffectiveHead')
                .mockImplementation((stream) => {
                  const before = head(stream) ?? {
                    streamType: 'match' as const,
                    streamId: MATCH,
                    branchId: 'main',
                    revision: host!.getSessionForTests().events.length,
                    effectiveGeneration: 1,
                    installedAt: AT,
                    digest: '',
                  };
                  return {
                    ...before,
                    [field]:
                      field === 'branchId'
                        ? 'rewound'
                        : before.effectiveGeneration + 1,
                  };
                });
            }
            return result;
          });
        await playerMove();
        expect(signalled).toBe(true);
        expect(opponentLocks(await store.getEvents(MATCH))).toEqual([]);
        expect(
          host!.getSessionForTests().currentState.units.opponent.lockState,
        ).toBe(LockState.Pending);
      },
    );

    it.each(['host', 'guest'] as const)(
      'pauses on %s disconnect without granting opponent control',
      async (playerId) => {
        const { hostSocket, guestSocket } = await fixture(enabled);
        await intent({ kind: 'AdvancePhase' }, 'start-movement');
        const survivor = playerId === 'host' ? guestSocket : hostSocket;
        const paused = survivor.onKind('MatchPaused');
        host!.detachSocket(playerId === 'host' ? hostSocket : guestSocket);
        await paused;
        expect(host!.isPausedForReconnect()).toBe(true);
        const before = await store.getEvents(MATCH);
        await playerMove();
        expect(await store.getEvents(MATCH)).toEqual(before);
        expect((await store.getMatchMeta(MATCH)).hostPlayerId).toBe('host');
        expect(opponentLocks(before)).toEqual([]);
        assertHidden(survivor.frames);
      },
    );

    it('rejects forged client AI authority and opponent-unit commands without triggering the driver', async () => {
      await fixture(enabled);
      await intent({ kind: 'AdvancePhase' }, 'start-movement');
      const forged = {
        kind: 'Intent',
        matchId: MATCH,
        ts: AT,
        playerId: 'host',
        intentId: 'forged',
        intent: {
          kind: 'RunAITurn',
          side: 'opponent',
          unitId: 'opponent',
          internalAuthority: true,
        },
      };
      expect(IntentSchema.safeParse(forged).success).toBe(false);
      const before = await store.getEvents(MATCH);
      const unit = host!.getSessionForTests().currentState.units.opponent;
      const result = await intent(
        {
          kind: 'Move',
          unitId: 'opponent',
          to: unit.position,
          facing: 0,
          movementType: 'stationary',
        },
        'forged-move',
      );
      expect(
        result.some(
          (frame) => frame.kind === 'Error' && frame.code === 'INVALID_INTENT',
        ),
      ).toBe(true);
      expect(await store.getEvents(MATCH)).toEqual(before);
    });

    it('honors campaign GM loss during a decision and resumes only on that GM reconnect', async () => {
      const entry = await getCampaignHostRegistry().register(
        'campaign-vessel',
        {
          campaignId: 'campaign',
          hostPlayerId: 'host',
          roomCode: 'ABC234',
          state: createEmptyCampaignState('campaign'),
        },
      );
      entry.syncSession.noteGmConnected();
      const { hostSocket } = await fixture(enabled);
      await intent({ kind: 'AdvancePhase' }, 'start-movement');
      const read = store.getCommandReceipt;
      const receipt = jest
        .spyOn(store, 'getCommandReceipt')
        .mockImplementation(async (matchId, commandId) => {
          const prior = await read(matchId, commandId);
          if (commandId.startsWith('coop-ai:'))
            entry.syncSession.noteGmDisconnected();
          return prior;
        });
      await playerMove();
      receipt.mockRestore();
      expect(opponentLocks(await store.getEvents(MATCH))).toEqual([]);
      expect(host!.isPausedForReconnect()).toBe(true);
      const append = store.appendCommandBatch;
      let committed!: () => void;
      const signal = new Promise<void>((resolve) => {
        committed = resolve;
      });
      jest
        .spyOn(store, 'appendCommandBatch')
        .mockImplementation(async (matchId, batch) => {
          const result = await append(matchId, batch);
          if (batch.commandId.startsWith('coop-ai:')) committed();
          return result;
        });
      entry.syncSession.noteGmConnected();
      await bounded(signal);
      await host!.handleSessionJoin(
        hostSocket,
        'host',
        undefined,
        undefined,
        undefined,
        REPLAY_FIDELITY_READER_MAX_VERSION,
      );
      expect(opponentLocks(await store.getEvents(MATCH))).toHaveLength(1);
    });

    it('rejects reserved internal command identities from a player', async () => {
      await fixture(enabled);
      const before = await store.getEvents(MATCH);
      const result = await intent({ kind: 'AdvancePhase' }, 'coop-ai:forged');
      expect(
        result.some(
          (frame) => frame.kind === 'Error' && frame.code === 'AUTH_REJECTED',
        ),
      ).toBe(true);
      expect(await store.getEvents(MATCH)).toEqual(before);
    });

    it.each(['close', 'disconnect'] as const)(
      'invalidates an in-flight decision on %s',
      async (action) => {
        const { guestSocket, hostSocket } = await fixture(enabled);
        await intent({ kind: 'AdvancePhase' }, 'start-movement');
        const paused =
          action === 'disconnect'
            ? hostSocket.onKind('MatchPaused')
            : Promise.resolve();
        const read = store.getCommandReceipt;
        let observed = false;
        jest
          .spyOn(store, 'getCommandReceipt')
          .mockImplementation(async (matchId, commandId) => {
            const prior = await read(matchId, commandId);
            if (commandId.startsWith('coop-ai:')) {
              observed = true;
              if (action === 'close') await host!.closeMatch();
              else host!.detachSocket(guestSocket);
            }
            return prior;
          });
        await playerMove();
        expect(observed).toBe(true);
        await paused;
        expect(opponentLocks(await store.getEvents(MATCH))).toEqual([]);
      },
    );

    it.each(['versus', 'vessel'] as const)(
      'does not engage for a %s',
      async (scope) => {
        await fixture(enabled, scope);
        await intent({ kind: 'AdvancePhase' }, 'start-movement');
        await playerMove();
        expect(opponentLocks(await store.getEvents(MATCH))).toEqual([]);
        expect(
          host!.getSessionForTests().currentState.units.opponent.lockState,
        ).toBe(LockState.Pending);
      },
    );
  });
});

/**
 * Release 4 only: the order choice that precedes every activation, the
 * refusal of an unfinished decision, and fogged reveal at a unit's lock.
 */
describe.each([false, true])(
  'release 4 co-op opponent turn order authority=%s',
  (enabled) => {
    ownMatchPerCase();

    const ofType = (events: readonly IGameEvent[], type: GameEventType) =>
      events.filter((event) => event.type === type);

    async function joinAs(playerId: string) {
      const next = socket();
      expect(await host!.admitSocket(next, playerId)).not.toBeNull();
      await host!.handleSessionJoin(
        next,
        playerId,
        undefined,
        undefined,
        undefined,
        REPLAY_FIDELITY_READER_MAX_VERSION,
      );
      return next;
    }

    it('defers as the automated initiative winner before any unit is active, under its own command', async () => {
      // Seed 1: the opponent wins initiative.
      await fixture(enabled);
      const advanced = await intent({ kind: 'AdvancePhase' }, 'start-movement');
      expect(advanced.filter((frame) => frame.kind === 'Error')).toEqual([]);
      const stored = await store.getEvents(MATCH);
      expect(ofType(stored, GameEventType.InitiativeRolled)).toHaveLength(1);
      const orders = ofType(stored, GameEventType.InitiativeOrderSet);
      expect(orders.map((event) => event.payload)).toEqual([
        expect.objectContaining({
          winner: GameSide.Opponent,
          firstMover: GameSide.Player,
          secondMover: GameSide.Opponent,
        }),
      ]);
      // The choice is the opponent's command, keyed to the accepted head
      // with no acting unit; the host's own advance only rolled.
      const receipt = (await store.getLastCommandReceipt(MATCH))!;
      expect(receipt.actorId).toBe('server:coop-opponent');
      expect(orders[0].sequence).toBeGreaterThanOrEqual(receipt.firstRevision);
      expect(orders[0].sequence).toBeLessThanOrEqual(receipt.lastRevision);
      const head = store.readEffectiveHead({
        streamType: 'match',
        streamId: MATCH,
      });
      expect(receipt.commandId).toBe(
        'coop-ai:' +
          createHash('sha256')
            .update(
              JSON.stringify([
                MATCH,
                head?.branchId ?? 'main',
                receipt.firstRevision,
                head?.effectiveGeneration ?? 1,
                null,
              ]),
            )
            .digest('hex'),
      );
      const session = host!.getSessionForTests();
      expect(session.currentState.phase).toBe(GamePhase.Movement);
      expect(getActivePhaseUnitId(session)).toBe('player-a');
      expect(opponentLocks(stored)).toEqual([]);
    });

    it('resumes a recorded automated initiative choice after restart without rolling again', async () => {
      await fixture(enabled);
      const read = store.getCommandReceipt;
      let commandId = '';
      const interrupted = jest
        .spyOn(store, 'getCommandReceipt')
        .mockImplementation(async (matchId, id) => {
          if (id.startsWith('coop-ai:')) {
            commandId = id;
            throw new Error('injected-before-decision');
          }
          return read(matchId, id);
        });
      await intent({ kind: 'AdvancePhase' }, 'start-movement');
      interrupted.mockRestore();
      expect(commandId.startsWith('coop-ai:')).toBe(true);
      expect(pendingInitiativeWinner(host!.getSessionForTests())).toBe(
        GameSide.Opponent,
      );
      const rolled = ofType(
        await store.getEvents(MATCH),
        GameEventType.InitiativeRolled,
      );
      expect(rolled).toHaveLength(1);

      const reopened = await coldReopen();
      const guest = await joinAs('guest');

      const stored = await store.getEvents(MATCH);
      expect(ofType(stored, GameEventType.InitiativeRolled)).toEqual(rolled);
      expect(
        ofType(stored, GameEventType.InitiativeOrderSet).map(
          (event) => (event.payload as { firstMover: GameSide }).firstMover,
        ),
      ).toEqual([GameSide.Player]);
      expect((await store.getLastCommandReceipt(MATCH))!.commandId).toBe(
        commandId,
      );
      expect(getActivePhaseUnitId(host!.getSessionForTests())).toBe('player-a');
      assertPrivate(reopened.frames);
      assertPrivate(guest.frames);
    });

    it.each([
      {
        fault: 'leaves its activation open',
        remedy: 'a player joins again',
        act: () => undefined,
        restarts: false,
      },
      {
        fault: 'fails',
        remedy: 'the server restarts',
        act: () => {
          throw new Error('Only the active unit can declare or lock an action');
        },
        restarts: true,
      },
    ])(
      'refuses an opponent decision that $fault, and goes on once $remedy',
      async ({ act, restarts }) => {
        const { hostSocket, guestSocket } = await fixture(enabled);
        await intent({ kind: 'AdvancePhase' }, 'start-movement');
        const actual = jest.requireActual<
          typeof import('../ServerMatchHostDecision')
        >('../ServerMatchHostDecision').decideCommandBatch;
        // Test-only: an AI that does not act for its unit.
        const idle = jest
          .spyOn(hostDecision, 'decideCommandBatch')
          .mockImplementation((live, command, deps) =>
            typeof command !== 'function'
              ? actual(live, command, deps)
              : actual(
                  live,
                  (scratch) => {
                    Reflect.set(scratch, 'runAITurn', act);
                    command(scratch);
                  },
                  deps,
                ),
          );
        // The player's move commits; the opponent's unfinished decision is
        // refused with the generic reason, never the engine's.
        expect(
          (await playerMove()).filter((frame) => frame.kind === 'Error'),
        ).toEqual([
          expect.objectContaining({
            code: 'INVALID_INTENT',
            intentId: expect.stringMatching(/^coop-ai:/),
            reason: 'That order is not possible now.',
          }),
        ]);
        expect(await opponentCommandEvents()).toHaveLength(1); // the deferral
        const session = host!.getSessionForTests();
        expect(getActivePhaseUnitId(session)).toBe('opponent');
        expect(session.currentState.units.opponent.lockState).toBe(
          LockState.Pending,
        );
        expect(opponentLocks(await store.getEvents(MATCH))).toEqual([]);
        for (const frames of [hostSocket.frames, guestSocket.frames])
          expect(JSON.stringify(frames)).not.toContain(
            'opponent-decision-incomplete',
          );

        // Nobody else can act for the computer meanwhile.
        expect(
          (
            await intentAs(
              'guest',
              { kind: 'Pass', unitId: 'player-b' },
              'wait',
            )
          ).filter((frame) => frame.kind === 'Error'),
        ).toHaveLength(1);

        // The real AI completes the same activation on a seated retry.
        idle.mockRestore();
        let joining = { ws: hostSocket, playerId: 'host' };
        if (restarts) {
          await coldReopen();
          joining = { ws: socket(), playerId: 'guest' };
          await host!.admitSocket(joining.ws, 'guest');
        }
        await host!.handleSessionJoin(
          joining.ws,
          joining.playerId,
          undefined,
          undefined,
          undefined,
          REPLAY_FIDELITY_READER_MAX_VERSION,
        );
        expect(opponentLocks(await store.getEvents(MATCH))).toHaveLength(1);
        expect(getActivePhaseUnitId(host!.getSessionForTests())).toBe(
          'player-b',
        );
      },
    );

    it('reveals a visible opponent move at its lock to the seats, and to a watcher as both sides know it', async () => {
      const { hostSocket, guestSocket } = await fixture(enabled);
      await intent({ kind: 'AdvancePhase' }, 'start-movement');
      await playerMove();
      expect(opponentLocks(await store.getEvents(MATCH))).toHaveLength(1);
      const declarations = (frames: readonly IServerMessage[]) =>
        frames
          .flatMap((frame) =>
            frame.kind === 'Event'
              ? eventsIn(frame.event)
              : frame.kind === 'ReplayChunk'
                ? frame.events.flatMap(eventsIn)
                : [],
          )
          .filter((event) =>
            isOpponentEvent(event, GameEventType.MovementDeclared),
          );
      // The host must have committed this exact lock at the instant
      // either player receives the route. The wire then follows fold order.
      const [lock] = opponentLocks(await store.getEvents(MATCH));
      expect(hostSocket.moveLocksAtDelivery).toEqual([[lock.id]]);
      expect(guestSocket.moveLocksAtDelivery).toEqual([[lock.id]]);
      expect(declarations(hostSocket.frames)).toHaveLength(1);
      expect(declarations(guestSocket.frames)).toHaveLength(1);
      assertHidden(hostSocket.frames);
      assertHidden(guestSocket.frames);
      await store.updateMatchMeta(MATCH, {
        seats: addSpectatorSeat([], {
          playerId: 'watcher',
          displayName: 'Watcher',
        }),
      });
      const watcher = await joinAs('watcher');
      expect(watcher.frames.map((frame) => frame.kind)).toContain('ReplayEnd');
      // The opponent knows its own move and the players saw it, so a watcher
      // is told it, with no more than the players read.
      expect(declarations(watcher.frames).map((move) => move.payload)).toEqual(
        declarations(hostSocket.frames).map((move) => move.payload),
      );
      expect(declarations(watcher.frames)[0]!.payload).not.toHaveProperty(
        'mpUsed',
      );
      // Reconnect agrees with live delivery for each entitled seat.
      for (const seat of ['host', 'guest']) {
        const rejoined = await joinAs(seat);
        expect(declarations(rejoined.frames)).toHaveLength(1);
        assertHidden(rejoined.frames);
      }
    });
  },
);

// Roadmap 2.5.2: mode 'off' writes no journal rows; see matchJournalAuthority.ts.
// Real host, real DurableMatchStore, real SQLiteService journal tables.
// Battles begun before the journal keep a host without one.
describe('journal authority mode off', () => {
  ownMatchPerCase();

  function journalRowCounts() {
    const db = getSQLiteService().getDatabase();
    const count = (table: string) =>
      (
        db
          .prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE stream_id = ?`)
          .get(MATCH) as { n: number }
      ).n;
    return {
      events: count('event_journal_events'),
      batches: count('event_journal_batches'),
      streamHeads: count('event_journal_stream_heads'),
      branches: count('event_history_branches'),
      effectiveHeads: count('event_history_effective_heads'),
    };
  }
  const none = {
    events: 0,
    batches: 0,
    streamHeads: 0,
    branches: 0,
    effectiveHeads: 0,
  };

  it('writes no journal rows for a player intent and a co-op opponent command, and recovers the same digest from match events alone', async () => {
    expect(COMBAT_JOURNAL_AUTHORITY_MODE).toBe('enabled');
    await fixture(false);
    expect(getCombatJournalAuthorityMode()).toBe('off');
    await intent({ kind: 'AdvancePhase' }, 'start-movement');
    const commit = jest.spyOn(
      journalAuthority,
      'commitJournalAuthorityCommand',
    );
    const frames = await playerMove();
    expect(frames.filter((frame) => frame.kind === 'Error')).toEqual([]);
    // The opponent command went through the per-host commit path.
    expect(commit).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ playerId: 'server:coop-opponent' }),
      expect.any(Function),
    );
    const stored = await store.getEvents(MATCH);
    expect(
      stored
        .filter((event) => event.type === GameEventType.MovementLocked)
        .map((event) => event.actorId),
    ).toEqual(['player-a', 'opponent']);
    expect((await store.getLastCommandReceipt(MATCH))!.actorId).toBe(
      'server:coop-opponent',
    );
    expect(journalRowCounts()).toEqual(none);
    // Restart recovery consults a journal head at any mode; with none
    // written it takes the legacy arm (match events alone).
    expect(await consultMatchRecoveryJournalHead(store, MATCH)).toEqual({
      kind: 'legacy',
    });

    const liveDigest = digestCommandPostState(host!.getSessionForTests());
    expect(digestCommandPostState(foldMatchSession(MATCH, stored))).toBe(
      liveDigest,
    );
    await coldReopen();
    expect(await store.getEvents(MATCH)).toEqual(stored);
    expect(digestCommandPostState(host!.getSessionForTests())).toBe(liveDigest);
    expect(journalRowCounts()).toEqual(none);
  });
});
