/**
 * MP-RECOVERY-UNITS-1 / FINDING-A1-REV-1: packaged boot recovery runs
 * before server.js listens, so the server-side fetch catalog (HTTP to
 * this same server) cannot answer and every canonical unit was skipped.
 * A restarted active match must still hold adapted catalog units and
 * accept a real unit action, with no HTTP catalog request at all.
 */

import type {
  IMatchMeta,
  IMatchStore,
} from '@/lib/multiplayer/server/IMatchStore';
import type {
  IGameCreatedPayload,
  IGameEvent,
  IInitiativeOrderSetPayload,
  IInitiativeRolledPayload,
} from '@/types/gameplay';

import { InteractiveSession } from '@/engine/InteractiveSession';
import { deriveAdaptedUnitsFromSession } from '@/engine/InteractiveSession.recovery';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import { resetCanonicalUnitService } from '@/services/units/CanonicalUnitService';
import { readServerCustomCombatDefinition } from '@/services/units/serverCustomCombatDefinition';
import { GameEventType, GamePhase, GameSide } from '@/types/gameplay';
import { Facing } from '@/types/gameplay/HexGridInterfaces';
import { defaultSeats } from '@/types/multiplayer/Lobby';
import { nowIso, type IServerMessage } from '@/types/multiplayer/Protocol';
import { historicalBattleEvents } from '@/utils/gameplay/__tests__/historicalBattle';
import { toMovementCapability } from '@/utils/gameplay/adaptedUnitProjection';
import { hydrateGameSessionFromEvents } from '@/utils/gameplay/gameSession';
import { pendingInitiativeWinner } from '@/utils/gameplay/turnSequence';

import { DurableMatchStore } from '../DurableMatchStore';
import { InMemoryMatchStore } from '../InMemoryMatchStore';
import { MatchHostRegistry } from '../MatchHostRegistry';
import { rebuildSessionFromEvents } from '../MatchRecovery';
import {
  buildDefaultMatchUnitBootstrap,
  buildMatchHostBootstrapFromMeta,
} from '../matchUnitBootstrap';
import { ServerMatchHost } from '../ServerMatchHost';
import { publicCatalogFetch } from './publicCatalogFetch.test-helpers';

const RECOVERY_MATCH_ID = 'boot-recovery-canonical-units';
const SKIP_WARNING = /not found in the (server )?canonical catalog/;

async function flushInitialEventPersist(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
}

/** The listener is not bound yet: every HTTP-to-self request fails. */
function mockPreListenFetch(): typeof fetch {
  return (async () => {
    throw new TypeError('fetch failed: connect ECONNREFUSED (listener not up)');
  }) as typeof fetch;
}

function activeRecoveryMeta(): IMatchMeta {
  const now = '2026-10-18T00:00:00.000Z';
  const seats = defaultSeats('1v1').map((seat) =>
    seat.slotId === 'alpha-1'
      ? {
          ...seat,
          occupant: { playerId: 'pid_host', displayName: 'Host' },
          ready: true,
        }
      : seat.slotId === 'bravo-1'
        ? {
            ...seat,
            occupant: { playerId: 'pid_guest', displayName: 'Guest' },
            ready: true,
          }
        : seat,
  );
  return {
    matchId: RECOVERY_MATCH_ID,
    hostPlayerId: 'pid_host',
    playerIds: ['pid_host', 'pid_guest'],
    sideAssignments: [
      { playerId: 'pid_host', side: 'player' },
      { playerId: 'pid_guest', side: 'opponent' },
    ],
    status: 'active',
    createdAt: now,
    updatedAt: now,
    config: { mapRadius: 4, turnLimit: 8 },
    layout: '1v1',
    seats,
    unitBootstrap: buildDefaultMatchUnitBootstrap('1v1', 4),
  };
}

function hostIntent(
  playerId: string,
  intent: Record<string, unknown>,
): Parameters<ServerMatchHost['handleIntent']>[0] {
  return {
    kind: 'Intent',
    matchId: RECOVERY_MATCH_ID,
    ts: nowIso(),
    playerId,
    intent,
  } as Parameters<ServerMatchHost['handleIntent']>[0];
}

function errorsIn(broadcasts: readonly IServerMessage[]): IServerMessage[] {
  return broadcasts.filter((message) => message.kind === 'Error');
}

/** The seated player the server assigned to a side. */
function controllerOf(meta: IMatchMeta, side: GameSide): string {
  const playerId = meta.sideAssignments?.find(
    (assignment) => assignment.side === side,
  )?.playerId;
  if (playerId === undefined) throw new Error(`No player seated on ${side}`);
  return playerId;
}

/**
 * A release 2 producer wrote InitiativeOrderSet right after its
 * InitiativeRolled, repeating that roll's winner and movesFirst. A
 * rewritten log holding any other order marker was never producible
 * under the six-phase rules, so the legacy comparisons would prove
 * nothing about real legacy recordings.
 */
function expectSixPhaseInitiativeOrder(events: readonly IGameEvent[]): void {
  const markers = events.flatMap((event, index) =>
    event.type === GameEventType.InitiativeOrderSet ? [index] : [],
  );
  expect(markers.length).toBeGreaterThan(0);
  for (const index of markers) {
    const rolled = events[index - 1];
    expect(rolled?.type).toBe(GameEventType.InitiativeRolled);
    const roll = rolled!.payload as IInitiativeRolledPayload;
    const order = events[index].payload as IInitiativeOrderSetPayload;
    expect(order).toEqual({
      winner: roll.winner,
      firstMover: roll.movesFirst,
      secondMover:
        roll.movesFirst === GameSide.Player
          ? GameSide.Opponent
          : GameSide.Player,
    });
  }
}

/**
 * Process one: launch the match while the listener answers HTTP, then
 * advance into Movement. Returns the durable store a restart reopens.
 *
 * `legacy` launches the same meta six-phase (`sequencedTurns: false`), so
 * its played suffix is one a release 2 producer wrote and a
 * `historicalBattleEvents` rewrite of it is a genuine legacy log. The
 * release 4 launch is never rewritten.
 */
async function launchedStoreInMovement(
  producer: 'current' | 'legacy' = 'current',
  store: IMatchStore = new InMemoryMatchStore({ quiet: true }),
): Promise<IMatchStore> {
  global.fetch = publicCatalogFetch();
  const meta = activeRecoveryMeta();
  await store.createMatch(meta);
  const bootstrap = await buildMatchHostBootstrapFromMeta(meta, {
    diceSeed: 7,
  });
  expect(bootstrap.sequencedTurns).toBe(true);
  const host = ServerMatchHost.create(
    meta.matchId,
    store,
    producer === 'legacy' ? { ...bootstrap, sequencedTurns: false } : bootstrap,
  );
  await flushInitialEventPersist();
  expect(host.getSessionForTests().currentState.sequencedTurns ?? false).toBe(
    producer === 'current',
  );
  if (producer === 'legacy') {
    for (let guard = 0; guard < 6; guard += 1) {
      if (host.getSessionForTests().currentState.phase === GamePhase.Movement)
        break;
      const broadcasts = await host.handleIntent(
        hostIntent('pid_host', { kind: 'AdvancePhase' }),
      );
      expect(errorsIn(broadcasts)).toEqual([]);
    }
    expect(host.getSessionForTests().currentState.phase).toBe(
      GamePhase.Movement,
    );
    const events = await store.getEvents(RECOVERY_MATCH_ID, 0);
    expect(events[0].payload).not.toHaveProperty('turnSequence');
    expect(events.at(-1)?.type).not.toBe(GameEventType.GameCreated);
    return store;
  }
  let chosenFirstMover: GameSide | null = null;
  for (let guard = 0; guard < 6; guard += 1) {
    if (host.getSessionForTests().currentState.phase === GamePhase.Movement) {
      break;
    }
    // Release 4: once initiative is rolled, only the winner's controller
    // may advance, and only by choosing the order (here the loser first).
    const winner = pendingInitiativeWinner(host.getSessionForTests());
    const firstMover =
      winner === null
        ? undefined
        : winner === GameSide.Player
          ? GameSide.Opponent
          : GameSide.Player;
    const broadcasts = await host.handleIntent(
      hostIntent(
        winner === null ? 'pid_host' : controllerOf(meta, winner),
        firstMover === undefined
          ? { kind: 'AdvancePhase' }
          : { kind: 'AdvancePhase', firstMover },
      ),
    );
    expect(errorsIn(broadcasts)).toEqual([]);
    if (firstMover !== undefined) chosenFirstMover = firstMover;
  }
  expect(host.getSessionForTests().currentState.phase).toBe(GamePhase.Movement);
  expect(chosenFirstMover).not.toBeNull();
  expect(host.getSessionForTests().currentState.firstMover).toBe(
    chosenFirstMover,
  );
  // Process one dies here (no closeMatch: that would mark the match closed).
  return store;
}

/** The same durable log with a finite config.seed on its GameCreated. */
function withRecoverySeed(
  events: readonly IGameEvent[],
  seed: number,
): IGameEvent[] {
  return events.map((event) => {
    if (event.type !== GameEventType.GameCreated) return event;
    const payload = event.payload as IGameCreatedPayload;
    return {
      ...event,
      payload: { ...payload, config: { ...payload.config, seed } },
    };
  });
}

describe('boot recovery resolves canonical units before the listener is up', () => {
  const realFetch = global.fetch;
  let warn: jest.SpyInstance;

  beforeEach(() => {
    resetCanonicalUnitService();
    warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    global.fetch = realFetch;
    resetCanonicalUnitService();
    warn.mockRestore();
    resetSQLiteService();
  });

  it('recovers adapted catalog units and accepts a unit Move after restart, with no HTTP catalog', async () => {
    // A journaled battle is only recovered from a durable store.
    getSQLiteService({ path: ':memory:' }).initialize();
    const store = await launchedStoreInMovement(
      'current',
      new DurableMatchStore({ path: ':memory:' }),
    );

    // Process two: same durable store, empty process caches, no listener.
    resetCanonicalUnitService();
    const preListenFetch = jest.fn(mockPreListenFetch());
    global.fetch = preListenFetch as unknown as typeof fetch;
    warn.mockClear();

    const registry = new MatchHostRegistry({ store });
    const boot = await registry.recoverActiveMatches();
    expect(boot.recovered).toBe(1);
    expect(boot.failed).toBe(0);

    const skipped = warn.mock.calls
      .map((call) => String(call[0]))
      .filter((line) => SKIP_WARNING.test(line));
    expect(skipped).toEqual([]);
    expect(preListenFetch).not.toHaveBeenCalled();

    const host = registry.get(RECOVERY_MATCH_ID);
    expect(host).not.toBeNull();
    // One real unit action: walk the Atlas one hex. A host without
    // adapted state answers movement_invalid / NoMovementCapability.
    const unitId = 'player-1-atlas-as7-d';
    const from = host!.getSessionForTests().currentState.units[unitId].position;
    const neighbours: ReadonlyArray<readonly [number, number, Facing]> = [
      [0, -1, Facing.North],
      [1, -1, Facing.Northeast],
      [1, 0, Facing.Southeast],
      [0, 1, Facing.South],
      [-1, 1, Facing.Southwest],
      [-1, 0, Facing.Northwest],
    ];
    const outcomes: {
      readonly types: string[];
      readonly reasons: unknown[];
    }[] = [];
    for (const [dq, dr, facing] of neighbours) {
      const broadcasts = await host!.handleIntent(
        hostIntent('pid_host', {
          kind: 'Move',
          unitId,
          to: { q: from.q + dq, r: from.r + dr },
          facing,
          movementType: 'walk',
        }),
      );
      const events = broadcasts.flatMap((message) =>
        message.kind === 'Event' ? [message.event as IGameEvent] : [],
      );
      outcomes.push({
        types: broadcasts.map((message) =>
          message.kind === 'Event'
            ? (message.event as IGameEvent).type
            : message.kind,
        ),
        reasons: events
          .filter((event) => event.type === GameEventType.MovementInvalid)
          .map((event) => (event.payload as { reason?: unknown }).reason),
      });
      if (
        events.some((event) => event.type === GameEventType.MovementDeclared)
      ) {
        break;
      }
    }
    expect(outcomes.flatMap((outcome) => outcome.reasons)).not.toContain(
      'NoMovementCapability',
    );
    expect(outcomes.at(-1)?.types).toContain(GameEventType.MovementDeclared);
    await registry.closeMatch(RECOVERY_MATCH_ID);
  });

  it('opens a match still in its lobby again when a player comes back', async () => {
    global.fetch = publicCatalogFetch();
    const store = new InMemoryMatchStore({ quiet: true });
    await store.createMatch({ ...activeRecoveryMeta(), status: 'lobby' });
    const first = await new MatchHostRegistry({ store }).getOrCreate(
      RECOVERY_MATCH_ID,
    );
    expect(first).not.toBeNull();
    const opening = await store.getEvents(RECOVERY_MATCH_ID, 0);

    // Process two. The boot pass rebuilds only matches being played.
    resetCanonicalUnitService();
    const registry = new MatchHostRegistry({ store });
    expect((await registry.recoverActiveMatches()).recovered).toBe(0);
    const [host, same] = await Promise.all([
      registry.getOrCreate(RECOVERY_MATCH_ID),
      registry.getOrCreate(RECOVERY_MATCH_ID),
    ]);

    expect(host).not.toBeNull();
    expect(same).toBe(host);
    expect(await store.getEvents(RECOVERY_MATCH_ID, 0)).toEqual(opening);
    host!.attachSocket(
      { readyState: 1, send: () => undefined, close: () => undefined },
      'pid_guest',
    );
    const launched = await host!.handleIntent(
      hostIntent('pid_host', { kind: 'LaunchMatch' }),
    );
    expect(errorsIn(launched)).toEqual([]);
    expect((await store.getMatchMeta(RECOVERY_MATCH_ID)).status).toBe('active');
    await registry.closeMatch(RECOVERY_MATCH_ID);
  });

  it('rebuilds the same adapted units from disk as the listening HTTP catalog (legacy producer)', async () => {
    const store = await launchedStoreInMovement('legacy');
    // The hosted log as every match stored it before activation.
    const events = historicalBattleEvents(
      await store.getEvents(RECOVERY_MATCH_ID, 0),
    );
    expectSixPhaseInitiativeOrder(events);

    global.fetch = publicCatalogFetch();
    resetCanonicalUnitService();
    const viaHttp = await InteractiveSession.fromSessionAsync(
      hydrateGameSessionFromEvents(RECOVERY_MATCH_ID, events),
      readServerCustomCombatDefinition,
    );

    resetCanonicalUnitService();
    const preListenFetch = jest.fn(mockPreListenFetch());
    global.fetch = preListenFetch as unknown as typeof fetch;
    const viaDisk = await rebuildSessionFromEvents(RECOVERY_MATCH_ID, events);
    expect(preListenFetch).not.toHaveBeenCalled();

    for (const unitId of [
      'player-1-atlas-as7-d',
      'opponent-1-marauder-mad-3r',
    ]) {
      expect(viaDisk.getMovementCapability(unitId)).not.toBeNull();
      expect(viaDisk.getMovementCapability(unitId)).toEqual(
        viaHttp.getMovementCapability(unitId),
      );
      expect(viaDisk.getUnitWeapons(unitId).length).toBeGreaterThan(0);
      expect(viaDisk.getUnitWeapons(unitId)).toEqual(
        viaHttp.getUnitWeapons(unitId),
      );
    }
    expect(viaDisk.getState()).toEqual(viaHttp.getState());
  });

  it('rebuilds the same adapted units from disk as the listening HTTP catalog (current producer)', async () => {
    const store = await launchedStoreInMovement();
    const events = await store.getEvents(RECOVERY_MATCH_ID, 0);
    const session = hydrateGameSessionFromEvents(RECOVERY_MATCH_ID, events);
    // A hosted opening records the match's identity and public seed, and
    // its dice come from the host's provider, not from that seed.
    expect(events.every((event) => event.gameId === RECOVERY_MATCH_ID)).toBe(
      true,
    );
    expect(typeof session.config.seed).toBe('number');
    expect(session.config.houseRules).toBeDefined();

    // The HTTP adapter fromSessionAsync uses, against the listening catalog.
    global.fetch = publicCatalogFetch();
    resetCanonicalUnitService();
    const viaHttp = await deriveAdaptedUnitsFromSession(
      session,
      readServerCustomCombatDefinition,
    );

    resetCanonicalUnitService();
    const preListenFetch = jest.fn(mockPreListenFetch());
    global.fetch = preListenFetch as unknown as typeof fetch;
    const viaDisk = await rebuildSessionFromEvents(RECOVERY_MATCH_ID, events);
    expect(preListenFetch).not.toHaveBeenCalled();

    expect(viaHttp.map((unit) => unit.id).sort()).toEqual([
      'opponent-1-marauder-mad-3r',
      'player-1-atlas-as7-d',
    ]);
    for (const unit of viaHttp) {
      expect(viaDisk.getMovementCapability(unit.id)).not.toBeNull();
      expect(viaDisk.getMovementCapability(unit.id)).toEqual(
        toMovementCapability(unit),
      );
      expect(viaDisk.getUnitWeapons(unit.id).length).toBeGreaterThan(0);
      expect(viaDisk.getUnitWeapons(unit.id)).toEqual(unit.weapons);
    }
    expect(viaDisk.getSession().config).toEqual(session.config);
    expect(viaDisk.getState()).toEqual(session.currentState);
  });

  it('keeps the fromSessionAsync reseed rule for a seeded recovered session (legacy producer)', async () => {
    const store = await launchedStoreInMovement('legacy');
    // A seeded producer 2 opening. A current opening's seed is part of its
    // frozen record, so only a legacy one can be given a seed here.
    const events = withRecoverySeed(
      historicalBattleEvents(await store.getEvents(RECOVERY_MATCH_ID, 0)),
      4242,
    );
    expectSixPhaseInitiativeOrder(events);

    global.fetch = publicCatalogFetch();
    resetCanonicalUnitService();
    const viaHttp = await InteractiveSession.fromSessionAsync(
      hydrateGameSessionFromEvents(RECOVERY_MATCH_ID, events),
      readServerCustomCombatDefinition,
    );
    resetCanonicalUnitService();
    global.fetch = mockPreListenFetch();
    const viaDisk = await rebuildSessionFromEvents(RECOVERY_MATCH_ID, events);

    // AI movement draws on the session random; then walk past the next
    // initiative roll so the dice stream must match too.
    for (const side of [GameSide.Opponent, GameSide.Player]) {
      viaHttp.runAITurn(side);
      viaDisk.runAITurn(side);
    }
    for (let step = 0; step < 8; step += 1) {
      viaHttp.advancePhase();
      viaDisk.advancePhase();
    }
    const shape = (session: InteractiveSession) =>
      session
        .getSession()
        .events.slice(events.length)
        .map(({ type, turn, phase, payload }) => ({
          type,
          turn,
          phase,
          payload,
        }));
    expect(shape(viaDisk).map((event) => event.type)).toContain(
      GameEventType.InitiativeRolled,
    );
    expect(shape(viaDisk)).toEqual(shape(viaHttp));
  });
});
