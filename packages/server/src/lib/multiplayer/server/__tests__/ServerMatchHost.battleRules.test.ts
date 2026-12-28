import { EventEmitter } from 'node:events';

/**
 * Battle conditions and the Core house rules in a hosted match: the move the
 * server takes is the move the player's screen offers from its mirror.
 */
import type { IGameEvent, IPilotHitPayload } from '@/types/gameplay';
import type { IGameIntent } from '@/types/gameplay/GameSessionInterfaces';
import type { IServerMessage } from '@/types/multiplayer/Protocol';

import { rulesFingerprint } from '@/constants/appVersion';
import { adapted } from '@/engine/__tests__/catalogBattle';
import { createMinimalGrid } from '@/engine/GameEngine.helpers';
import {
  networkedGroundRange,
  networkedMoverContext,
  previewNetworkedMove,
} from '@/lib/multiplayer/__tests__/hostedMovementPlan.test-helpers';
import {
  declareMovementIntent,
  endPhaseIntent,
  passActivationIntent,
  toServerIntent,
} from '@/lib/multiplayer/gameIntentMap';
import { buildMirrorSession } from '@/lib/multiplayer/mirrorMatchSession';
import { buildHostGameUnitFromAdapted } from '@/lib/multiplayer/server/matchHostBootstrapSeeds';
import { SeededRandom } from '@/simulation/core/SeededRandom';
import {
  Facing,
  GameEventType,
  GamePhase,
  GameSide,
  MovementType,
  type IEnvironmentalConditions,
  type IHexGrid,
} from '@/types/gameplay';
import { REPLAY_FIDELITY_READER_MAX_VERSION } from '@/types/gameplay/ReplayFidelityVersion';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { defaultSeats } from '@/types/multiplayer/Lobby';
import { projectAdaptedUnits } from '@/utils/gameplay/adaptedUnitProjection';
import {
  createCriticalHitResolvedEvent,
  createHeatGeneratedEvent,
} from '@/utils/gameplay/gameEvents';
import { getActivePhaseUnitId } from '@/utils/gameplay/gameSession';
import { terrainStringFromFeatures } from '@/utils/gameplay/terrainEncoding';
import { pendingInitiativeWinner } from '@/utils/gameplay/turnSequence';

import type { IMatchSocket } from '../ServerMatchSocketTypes';

import { bindMultiplayerSocketConnection } from '../bindMultiplayerSocketConnection';
import { InMemoryMatchStore } from '../InMemoryMatchStore';
import { ServerMatchHost } from '../ServerMatchHost';
import { headOf, quotingHead, recordOnHost } from './viewerHead.test-helpers';

const HOST = 'pid_host';
const GUEST = 'pid_guest';
const MATCH = 'mp-battle-rules';
/** A dice seed for the seatbelt case below. */
const SEED = 6;
const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';

class WireSocket extends EventEmitter implements IMatchSocket {
  readonly sent: IServerMessage[] = [];
  readyState = 1;

  send(data: string): void {
    this.sent.push(JSON.parse(data) as IServerMessage);
  }

  close(): void {
    this.readyState = 3;
    this.emit('close');
  }

  private read(): { sequence?: number; event: object }[] {
    return this.sent.flatMap((frame) => {
      if (frame.kind === 'Event') {
        return [
          { sequence: frame.deliverySequence, event: frame.event as object },
        ];
      }
      return frame.kind === 'ReplayChunk'
        ? frame.events.map((event, index) => ({
            sequence: frame.deliverySequences?.[index],
            event: event as object,
          }))
        : [];
    });
  }

  ack(): void {
    this.emit(
      'message',
      JSON.stringify({
        kind: 'DeliveryAck',
        matchId: MATCH,
        ts: new Date().toISOString(),
        streamGeneration: headOf(this.sent).streamGeneration,
        deliverySequence: Math.max(
          0,
          ...this.read().map(({ sequence }) => sequence ?? 0),
        ),
      }),
    );
  }

  mirror() {
    const mirror = buildMirrorSession(
      this.read().map(({ sequence, event }) => ({ sequence, ...event })),
    );
    if (!mirror) throw new Error('No mirror');
    return mirror;
  }
}

const flush = async (): Promise<void> => {
  for (let i = 0; i < 4; i += 1) {
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
  }
};

interface IBattle {
  readonly optionalRules?: readonly string[];
  readonly environmentalConditions?: IEnvironmentalConditions;
  readonly grid?: IHexGrid;
  /** The host player's unit; the guest always has an Atlas. */
  readonly unit: string;
  readonly piloting?: number;
  readonly diceSeed?: number;
  /** Events already in the log when the players join, from this sequence on. */
  readonly opening?: (sequence: number) => readonly IGameEvent[];
}

/** A two-player hosted match, played up to the first movement phase. */
async function hosted(battle: IBattle) {
  const optionalRules = [...(battle.optionalRules ?? [])];
  const store = new InMemoryMatchStore({ quiet: true });
  const now = new Date().toISOString();
  const players = { 'alpha-1': HOST, 'bravo-1': GUEST } as const;
  await store.createMatch({
    matchId: MATCH,
    hostPlayerId: HOST,
    playerIds: [HOST, GUEST],
    sideAssignments: [
      { playerId: HOST, side: 'player' },
      { playerId: GUEST, side: 'opponent' },
    ],
    status: 'active',
    createdAt: now,
    updatedAt: now,
    config: { mapRadius: 8, turnLimit: 5, fogOfWar: false, optionalRules },
    layout: '1v1',
    seats: defaultSeats('1v1').map((seat) => ({
      ...seat,
      occupant: {
        playerId: players[seat.slotId as keyof typeof players],
        displayName: seat.slotId,
      },
      ready: true,
    })),
  });
  const mine = adapted(battle.unit, GameSide.Player, 'mine');
  const theirs = adapted(ATLAS, GameSide.Opponent, 'theirs');
  const host = ServerMatchHost.create(MATCH, store, {
    mapRadius: 8,
    turnLimit: 5,
    random: new SeededRandom(42),
    diceSeed: battle.diceSeed ?? 42,
    sequencedTurns: true,
    grid: battle.grid ?? createMinimalGrid(8),
    optionalRules,
    environmentalConditions: battle.environmentalConditions,
    playerUnits: [mine],
    opponentUnits: [theirs],
    gameUnits: [
      buildHostGameUnitFromAdapted(
        {
          unitId: 'mine',
          unitRef: battle.unit,
          piloting: battle.piloting,
          side: 'player',
        },
        GameSide.Player,
        mine,
        optionalRules,
      ),
      buildHostGameUnitFromAdapted(
        { unitId: 'theirs', unitRef: ATLAS, side: 'opponent' },
        GameSide.Opponent,
        theirs,
        optionalRules,
      ),
    ],
  });
  await flush();
  for (const event of battle.opening?.(
    host.getSessionForTests().events.length,
  ) ?? []) {
    await store.appendEvent(MATCH, event);
    recordOnHost(host, event);
  }
  const sockets = new Map<string, WireSocket>();
  /** Join on a new socket, as a player does at first and after a reload. */
  const join = async (playerId: string): Promise<void> => {
    sockets.get(playerId)?.close();
    const socket = new WireSocket();
    sockets.set(playerId, socket);
    await bindMultiplayerSocketConnection({
      socket,
      registry: { getOrCreate: async () => host },
      matchId: MATCH,
      verifiedPlayerId: playerId,
      logger: { error: jest.fn(), log: jest.fn(), warn: jest.fn() },
    });
    socket.emit(
      'message',
      JSON.stringify({
        kind: 'SessionJoin',
        matchId: MATCH,
        ts: new Date().toISOString(),
        playerId,
        token: playerId,
        replayFidelityReaderMaxVersion: REPLAY_FIDELITY_READER_MAX_VERSION,
        rulesFingerprint: rulesFingerprint(),
      }),
    );
    await flush();
  };
  await join(HOST);
  await join(GUEST);
  const session = () => host.getSessionForTests();
  let clock = Date.now();
  jest.spyOn(Date, 'now').mockImplementation(() => clock);
  let sent = 0;
  const send = async (playerId: string, intent: IGameIntent): Promise<void> => {
    const wire = toServerIntent(intent);
    if (!wire) throw new Error(`No wire form of ${intent.type}`);
    sent += 1;
    clock += 1000;
    const socket = sockets.get(playerId)!;
    socket.emit(
      'message',
      JSON.stringify(
        quotingHead(
          {
            kind: 'Intent',
            matchId: MATCH,
            ts: new Date().toISOString(),
            playerId,
            intent: wire,
            intentId: `intent-${sent}`,
          },
          socket.sent,
        ),
      ),
    );
    await flush();
    sockets.forEach((socket) => socket.ack());
    await flush();
  };
  /** Both players stand still or pass until `done`. */
  const playOn = async (done: () => boolean): Promise<void> => {
    for (let step = 0; !done(); step += 1) {
      const { phase, units } = session().currentState;
      if (step > 20) throw new Error(`Stuck in ${phase}`);
      const active = getActivePhaseUnitId(session());
      if (active) {
        const owner = active === 'mine' ? HOST : GUEST;
        await send(
          owner,
          phase === GamePhase.Movement
            ? declareMovementIntent(owner, {
                unitId: active,
                to: units[active].position,
                facing: units[active].facing,
                movementType: 'stationary',
              })
            : passActivationIntent(owner, active),
        );
        continue;
      }
      const winner = pendingInitiativeWinner(session());
      const playerId = winner === GameSide.Opponent ? GUEST : HOST;
      await send(
        playerId,
        endPhaseIntent(playerId, winner ? GameSide.Player : undefined),
      );
    }
  };
  // Play on until it is the host player's unit that moves.
  await playOn(
    () =>
      session().currentState.phase === GamePhase.Movement &&
      getActivePhaseUnitId(session()) === 'mine',
  );
  const capabilities = projectAdaptedUnits([mine]).movementByUnit;
  return {
    session,
    playOn,
    /** What the host player's screen knows and offers. */
    screen: () => {
      const mirror = sockets.get(HOST)!.mirror();
      const context = networkedMoverContext(
        mirror,
        [],
        GameSide.Player,
        capabilities,
      );
      if (!context) throw new Error('No mover');
      return { mirror, context };
    },
    move: (q: number, r: number, facing: Facing, movementType: MovementType) =>
      send(
        HOST,
        declareMovementIntent(HOST, {
          unitId: 'mine',
          to: { q, r },
          facing,
          movementType: movementType as 'walk' | 'run',
        }),
      ),
    rejoin: () => join(GUEST),
    /** The log the host player's screen rebuilds. */
    own: () => sockets.get(HOST)!.mirror(),
    /** The log the other player's screen rebuilds. */
    observed: () => sockets.get(GUEST)!.mirror(),
    close: () => host.closeMatch(),
  };
}

const FAIR: IEnvironmentalConditions = {
  light: 'daylight',
  precipitation: 'none',
  fog: 'none',
  blowingSand: false,
  wind: 'none',
  gravity: 1,
  atmosphere: 'standard',
  temperature: 'normal',
};

afterEach(() => jest.restoreAllMocks());

const HOVER = 'vehicles/Saracen Medium Hover Tank';
/** Thin, cold air at 1.5 G. */
const HARSH: IEnvironmentalConditions = {
  ...FAIR,
  gravity: 1.5,
  atmosphere: 'thin',
  temperature: 'extreme_cold',
};

// Running MP: a hovercraft 12, or 5 after thin air (-2), the cold (-2) and
// then gravity; an Atlas 5, or 3.
it.each([
  ['a hovercraft', HOVER, HARSH, 5],
  ["a 'Mech", ATLAS, HARSH, 3],
  ['a hovercraft in fair weather', HOVER, FAIR, 12],
])(
  'takes every run it offers to %s, the farthest of them included',
  async (_label, unit, environmentalConditions, runMP) => {
    const battle = await hosted({ unit, environmentalConditions });
    const { mirror, context } = battle.screen();
    for (const state of [battle.session().currentState, mirror.currentState]) {
      for (const id of ['mine', 'theirs']) {
        const { gravity = 1, airConditions } = state.units[id];
        expect([gravity, airConditions?.atmosphere]).toEqual(
          environmentalConditions === HARSH ? [1.5, 'thin'] : [1, undefined],
        );
      }
    }
    const offered = networkedGroundRange(mirror, context);
    expect(Math.max(...offered.map((hex) => hex.mpCost))).toBe(runMP);

    // Each offered hex has a facing the server's commit check takes.
    const draft = (to: { q: number; r: number }) =>
      [0, 1, 2, 3, 4, 5]
        .map((facing) => ({
          to,
          facing: facing as Facing,
          movementType: MovementType.Run,
        }))
        .find(
          (move) =>
            previewNetworkedMove(mirror, context, move).kind === 'accepted',
        );
    expect(offered.filter((hex) => !draft(hex.hex))).toEqual([]);

    const [farthest] = [...offered].sort((a, b) => b.mpCost - a.mpCost);
    const move = draft(farthest.hex)!;
    await battle.move(move.to.q, move.to.r, move.facing, move.movementType);
    expect(battle.session().currentState.units.mine.position).toEqual(move.to);
    await battle.close();
  },
);

/** Water of depth 1 everywhere but the two rows the sides deploy on. */
function flooded(): IHexGrid {
  const grid = createMinimalGrid(8);
  const terrain = terrainStringFromFeatures([
    { type: TerrainType.Water, level: 1 },
  ]);
  const hexes = new Map(grid.hexes);
  for (const [key, hex] of hexes) {
    if (Math.abs(hex.coord.r) < 5) hexes.set(key, { ...hex, terrain });
  }
  return { ...grid, hexes };
}

/** The host's unit goes one hex forward, off dry land into the water. */
async function wade(battle: IBattle, movementType: MovementType) {
  const match = await hosted({ ...battle, grid: flooded() });
  const { position, facing } = match.session().currentState.units.mine;
  const to = { q: position.q, r: position.r - 1 };
  await match.move(to.q, to.r, facing, movementType);
  expect(match.session().currentState.units.mine.position).toEqual(to);
  return match;
}

const count = (
  events: readonly { type: GameEventType }[],
  type: GameEventType,
): number => events.filter((event) => event.type === type).length;

it('takes a run into water under the Core water rule, and rolls only for it', async () => {
  const core = { unit: ATLAS, optionalRules: ['core_water'] };
  for (const [movementType, rolls] of [
    [MovementType.Walk, 0],
    [MovementType.Run, 1],
  ] as const) {
    const match = await wade(core, movementType);
    expect(count(match.session().events, GameEventType.PSRTriggered)).toBe(
      rolls,
    );
    await match.close();
  }
});

// Piloting 9: the roll for the water fails, and the pilot then rolls 8. The
// usual target is that of the failed roll, 8; the Core one is the skill, 9.
it('uses the Core seatbelt target for the pilot of a fallen unit', async () => {
  const wounds = async (optionalRules: readonly string[]) => {
    const match = await wade(
      { unit: ATLAS, piloting: 9, diceSeed: SEED, optionalRules },
      MovementType.Walk,
    );
    await match.playOn(
      () => count(match.session().events, GameEventType.PSRResolved) > 0,
    );
    const { events, currentState } = match.session();
    await match.close();
    expect(count(events, GameEventType.UnitFell)).toBe(1);
    return currentState.units.mine.pilotWounds;
  };
  expect(await wounds([])).toBe(0);
  expect(await wounds(['core_seatbelt'])).toBe(1);
});

// Piloting 9 and these dice: the first water check fails.
it('shows both players a move that ends where its water check failed', async () => {
  const battle = { unit: ATLAS, piloting: 9, diceSeed: SEED };
  const probe = await hosted(battle);
  const { position, facing } = probe.session().currentState.units.mine;
  await probe.close();
  const wet = { q: position.q, r: position.r - 1 };
  const base = createMinimalGrid(8);
  const hexes = new Map(base.hexes);
  const key = `${wet.q},${wet.r}`;
  hexes.set(key, {
    ...hexes.get(key)!,
    terrain: terrainStringFromFeatures([{ type: TerrainType.Water, level: 1 }]),
  });

  const match = await hosted({ ...battle, grid: { ...base, hexes } });
  await match.move(wet.q, wet.r - 1, facing, MovementType.Walk);

  for (const log of [match.session(), match.observed()]) {
    expect(count(log.events, GameEventType.MovementInterrupted)).toBe(1);
    expect(log.currentState.units.mine.position).toEqual(wet);
    expect(log.currentState.units.mine.prone).toBe(true);
    // The order reaches both screens ahead of the fall it led to.
    expect(count(log.events, GameEventType.MovementDeclared)).toBe(1);
    const at = (type: GameEventType) =>
      log.events.findIndex((event) => event.type === type);
    expect(at(GameEventType.MovementDeclared)).toBeLessThan(
      at(GameEventType.UnitFell),
    );
  }
  await match.close();
});

// The heat of the turn and then the vacuum wound the pilot, whose life support
// is gone. The roll waits for the end of the End phase, also over a reload.
it('shows both players one consciousness roll for two wounds of a turn', async () => {
  const play = async (optionalRules: readonly string[]) => {
    const match = await hosted({
      unit: ATLAS,
      optionalRules,
      environmentalConditions: { ...FAIR, atmosphere: 'vacuum' },
      opening: (sequence) => [
        createCriticalHitResolvedEvent(
          MATCH,
          sequence,
          1,
          GamePhase.Initiative,
          'theirs',
          'head',
          0,
          'life_support',
          'Life Support',
          'life support hit',
          true,
        ),
        createHeatGeneratedEvent(
          MATCH,
          sequence + 1,
          1,
          GamePhase.Initiative,
          'theirs',
          38,
          'external',
          38,
        ),
      ],
    });
    const logs = () =>
      [match.session(), match.own(), match.observed()].map((log) => ({
        wounds: log.events
          .filter(({ type }) => type === GameEventType.PilotHit)
          .map(({ phase, payload }) => ({
            phase,
            rolled: (payload as IPilotHitPayload).consciousnessCheckRequired,
          })),
        rolls: log.events
          .filter(({ type }) => type === GameEventType.ConsciousnessRolled)
          .map(({ phase, payload }) => ({ phase, ...payload })),
        pilotWounds: log.currentState.units.theirs.pilotWounds,
        pilotConscious: log.currentState.units.theirs.pilotConscious,
      }));
    await match.playOn(
      () => match.session().currentState.phase === GamePhase.End,
    );
    const wounded = logs();
    await match.rejoin();
    const { turn } = match.session().currentState;
    await match.playOn(() => match.session().currentState.turn > turn);
    const paid = logs();
    await match.close();
    return { wounded, paid };
  };

  const heat = { phase: GamePhase.Heat, rolled: false };
  const { wounded, paid } = await play(['core_consciousness']);
  for (const log of wounded)
    expect(log).toMatchObject({ wounds: [heat], rolls: [], pilotWounds: 1 });
  for (const log of paid) {
    expect(log).toMatchObject({
      wounds: [heat, { phase: GamePhase.End, rolled: false }],
      rolls: [{ phase: GamePhase.End, unitId: 'theirs', targetNumber: 5 }],
      pilotWounds: 2,
    });
    expect(log).toEqual(paid[0]);
  }

  // Without the rule each wound is rolled for as it falls.
  for (const log of (await play([])).paid)
    expect(log).toMatchObject({
      wounds: [
        { phase: GamePhase.Heat, rolled: true },
        { phase: GamePhase.End, rolled: true },
      ],
      rolls: [],
    });
});
