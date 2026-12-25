import '@/lib/p2p/localBattleHost';
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';

let mockAppendMatchEvent: jest.Mock;
let mockToast: jest.Mock;

jest.mock('@/lib/p2p/matchLogStorage', () => {
  const actual = jest.requireActual('@/lib/p2p/matchLogStorage');
  return {
    ...actual,
    matchLogStorage: {
      appendEvent: jest.fn(),
      markMatchCompleted: jest.fn(),
      getEventsForMatch: jest.fn(),
      getLastSequence: jest.fn(),
    },
  };
});

jest.mock('@/components/shared/Toast', () => ({
  toast: jest.fn(),
}));

if (typeof globalThis.structuredClone === 'undefined') {
  Object.defineProperty(globalThis, 'structuredClone', {
    value: <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T,
    writable: true,
    configurable: true,
  });
}

import type { IAdaptedUnit } from '@/engine/types';
import type { IWeapon } from '@/simulation/ai/types';

import { toast } from '@/components/shared/Toast';
import { createMinimalGrid } from '@/engine/GameEngine.helpers';
import { InteractiveSession } from '@/engine/InteractiveSession';
import { MatchLogStorage, matchLogStorage } from '@/lib/p2p/matchLogStorage';
import { SeededRandom } from '@/simulation/core/SeededRandom';
import {
  GamePhase,
  GameEventType,
  GameSide,
  LockState,
  type IGameConfig,
  type IGameEvent,
  type IGameSession,
  type IGameUnit,
} from '@/types/gameplay/GameSessionInterfaces';
import { Facing, MovementType } from '@/types/gameplay/HexGridInterfaces';
import {
  createGameStartedEvent,
  createPhaseChangedEvent,
} from '@/utils/gameplay/gameEvents';
import {
  advancePhase,
  createGameSession,
  startGame,
} from '@/utils/gameplay/gameSession';

const MATCH_ID = 'sess_rehydrate';
const APPEND_MATCH_ID = 'sess_append';
const MATCH_LOG_DIVERGENCE_MESSAGE =
  'Match log save failed — local state may diverge';

interface IAppendAndPersistHarness {
  session: IGameSession;
  runtimeContext: {
    setSession: (session: IGameSession) => void;
  };
  appendEvent: (event: IGameEvent) => void;
  hasMatchLogDiverged: () => boolean;
  isMatchLogHealthy: () => boolean;
}

function installFreshIndexedDB(): void {
  Object.defineProperty(globalThis, 'indexedDB', {
    value: new IDBFactory(),
    writable: true,
    configurable: true,
  });
}

function makeConfig(): IGameConfig {
  return {
    mapRadius: 7,
    turnLimit: 30,
    victoryConditions: ['elimination'],
    optionalRules: [],
  };
}

function makeUnits(): readonly IGameUnit[] {
  return [
    {
      id: 'unit-player',
      name: 'Atlas',
      side: GameSide.Player,
      unitRef: 'atlas-as7-d',
      pilotRef: 'pilot-player',
      gunnery: 4,
      piloting: 5,
    },
    {
      id: 'unit-opponent',
      name: 'Marauder',
      side: GameSide.Opponent,
      unitRef: 'marauder-mad-3r',
      pilotRef: 'pilot-opponent',
      gunnery: 4,
      piloting: 5,
    },
  ];
}

function makeWeapon(id: string): IWeapon {
  return {
    id,
    name: 'Medium Laser',
    shortRange: 3,
    mediumRange: 6,
    longRange: 9,
    damage: 5,
    heat: 3,
    minRange: 0,
    ammoPerTon: -1,
    destroyed: false,
  };
}

function makeAdaptedUnit(id: string, side: GameSide): IAdaptedUnit {
  return {
    id,
    side,
    position: side === GameSide.Player ? { q: 0, r: -2 } : { q: 0, r: 2 },
    facing: side === GameSide.Player ? Facing.North : Facing.South,
    heat: 0,
    movementThisTurn: MovementType.Stationary,
    hexesMovedThisTurn: 0,
    armor: {
      head: 9,
      center_torso: 31,
      left_torso: 22,
      right_torso: 22,
      left_arm: 17,
      right_arm: 17,
      left_leg: 21,
      right_leg: 21,
    },
    structure: {
      head: 3,
      center_torso: 21,
      left_torso: 14,
      right_torso: 14,
      left_arm: 11,
      right_arm: 11,
      left_leg: 14,
      right_leg: 14,
    },
    destroyedLocations: [],
    destroyedEquipment: [],
    ammo: {},
    pilotWounds: 0,
    pilotConscious: true,
    destroyed: false,
    lockState: LockState.Pending,
    weapons: [makeWeapon(`${id}-medium-laser`)],
    walkMP: 4,
    runMP: 6,
    jumpMP: 0,
  };
}

function makeInteractiveSession(): InteractiveSession {
  const playerUnits = [makeAdaptedUnit('unit-player', GameSide.Player)];
  const opponentUnits = [makeAdaptedUnit('unit-opponent', GameSide.Opponent)];
  return new InteractiveSession(
    7,
    30,
    new SeededRandom(42),
    createMinimalGrid(7),
    playerUnits,
    opponentUnits,
    makeUnits(),
  );
}

function makeAppendHarness(): IAppendAndPersistHarness {
  const interactiveSession =
    makeInteractiveSession() as unknown as IAppendAndPersistHarness;
  interactiveSession.session = createGameSession(makeConfig(), makeUnits(), {
    id: APPEND_MATCH_ID,
    createdAt: '2026-04-30T00:00:00.000Z',
  });
  return interactiveSession;
}

function makeAppendEvents(): readonly IGameEvent[] {
  const phaseChanges: readonly [GamePhase, GamePhase][] = [
    [GamePhase.Initiative, GamePhase.Movement],
    [GamePhase.Movement, GamePhase.WeaponAttack],
    [GamePhase.WeaponAttack, GamePhase.PhysicalAttack],
    [GamePhase.PhysicalAttack, GamePhase.Heat],
  ];

  return [
    createGameStartedEvent(APPEND_MATCH_ID, 1, GameSide.Player),
    ...phaseChanges.map(([fromPhase, toPhase], index) =>
      createPhaseChangedEvent(
        APPEND_MATCH_ID,
        index + 2,
        1,
        fromPhase,
        toPhase,
      ),
    ),
  ];
}

/** Lets a save run its promise steps, the fetch of the log among them. */
async function settlePersistence(): Promise<void> {
  for (let step = 0; step < 20; step += 1) await Promise.resolve();
}

function buildTwentyEventSession(): IGameSession {
  let session = createGameSession(makeConfig(), makeUnits(), {
    id: MATCH_ID,
    createdAt: '2026-04-30T00:00:00.000Z',
  });
  session = startGame(session, GameSide.Player);

  while (session.events.length < 20) {
    session = advancePhase(session);
  }

  return session;
}

describe('InteractiveSession.fromMatchLog', () => {
  let consoleErrorSpy: jest.SpyInstance;

  beforeEach(() => {
    installFreshIndexedDB();
    mockAppendMatchEvent = matchLogStorage.appendEvent as jest.Mock;
    mockToast = toast as jest.Mock;
    mockAppendMatchEvent.mockReset();
    mockToast.mockReset();
    consoleErrorSpy = jest
      .spyOn(console, 'error')
      .mockImplementation(() => undefined);
  });

  afterEach(() => {
    consoleErrorSpy.mockRestore();
  });

  it('hydrates a persisted match log into an equivalent game session', async () => {
    const storage = new MatchLogStorage({
      dbName: 'interactive-session-match-log-test',
      now: () => '2026-04-30T00:00:00.000Z',
    });
    const original = buildTwentyEventSession();

    await Promise.all(
      original.events.map((event) => storage.appendEvent(MATCH_ID, event)),
    );

    const hydrated = await InteractiveSession.fromMatchLog(MATCH_ID, storage);

    expect(hydrated.id).toBe(MATCH_ID);
    expect(hydrated.matchId).toBe(MATCH_ID);
    expect(hydrated.events).toHaveLength(20);
    expect(hydrated.events.map((event) => event.sequence)).toEqual(
      Array.from({ length: 20 }, (_, sequence) => sequence),
    );
    expect(hydrated.currentState).toEqual(original.currentState);
    storage.close();
  });

  it('throws a clear error for an unknown match id', async () => {
    const storage = new MatchLogStorage({
      dbName: 'interactive-session-missing-log-test',
      now: () => '2026-04-30T00:00:00.000Z',
    });

    await expect(
      InteractiveSession.fromMatchLog('sess_missing', storage),
    ).rejects.toThrow('Match log not found');
    storage.close();
  });

  it('surfaces a toast when the disk tail sequence differs from the hydrated in-memory log', async () => {
    const original = buildTwentyEventSession();
    const storage = {
      getEventsForMatch: jest.fn().mockResolvedValue(original.events),
      getLastSequence: jest.fn().mockResolvedValue(99),
    };

    await InteractiveSession.fromMatchLog(MATCH_ID, storage);

    expect(mockToast).toHaveBeenCalledWith({
      message: MATCH_LOG_DIVERGENCE_MESSAGE,
      variant: 'error',
    });
  });
});

describe('InteractiveSession match log persistence wiring', () => {
  let consoleErrorSpy: jest.SpyInstance;

  beforeEach(() => {
    mockAppendMatchEvent = matchLogStorage.appendEvent as jest.Mock;
    mockToast = toast as jest.Mock;
    mockAppendMatchEvent.mockReset().mockResolvedValue(undefined);
    (matchLogStorage.markMatchCompleted as jest.Mock)
      .mockReset()
      .mockResolvedValue(undefined);
    mockToast.mockReset();
    consoleErrorSpy = jest
      .spyOn(console, 'error')
      .mockImplementation(() => undefined);
  });

  afterEach(() => {
    consoleErrorSpy.mockRestore();
  });

  it('marks a single-player match completed only after its terminal append settles', async () => {
    const interactiveSession = makeInteractiveSession();
    const matchId = interactiveSession.getSession().id;
    let finish!: () => void;
    mockAppendMatchEvent.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
    );

    interactiveSession.concede(GameSide.Player);
    const ended = interactiveSession.getSession().events.at(-1)!;
    expect(ended.type).toBe(GameEventType.GameEnded);
    await settlePersistence();
    expect(matchLogStorage.markMatchCompleted).not.toHaveBeenCalled();
    finish();
    await settlePersistence();
    expect(matchLogStorage.markMatchCompleted).toHaveBeenCalledWith(
      matchId,
      ended.timestamp,
    );
  });

  it('keeps completion metadata active when a terminal append fails', async () => {
    mockAppendMatchEvent.mockRejectedValueOnce(
      new Error('terminal append failed'),
    );
    const interactiveSession = makeInteractiveSession();
    interactiveSession.concede(GameSide.Player);
    await settlePersistence();
    expect(matchLogStorage.markMatchCompleted).not.toHaveBeenCalled();
    expect(interactiveSession.hasMatchLogDiverged()).toBe(true);
  });

  it('reports a failed completion metadata write without removing the terminal event', async () => {
    const error = new Error('completion metadata failed');
    (matchLogStorage.markMatchCompleted as jest.Mock).mockRejectedValueOnce(
      error,
    );
    const interactiveSession = makeInteractiveSession();
    interactiveSession.abortMatch();
    await settlePersistence();
    await settlePersistence();
    expect(interactiveSession.getSession().events.at(-1)?.type).toBe(
      GameEventType.GameEnded,
    );
    expect(interactiveSession.hasMatchLogDiverged()).toBe(true);
    expect(consoleErrorSpy).toHaveBeenCalledWith(
      MATCH_LOG_DIVERGENCE_MESSAGE,
      error,
    );
  });

  it('does not mark completion for an ordinary event', async () => {
    const interactiveSession = makeInteractiveSession();
    interactiveSession.advancePhase();
    await settlePersistence();
    expect(matchLogStorage.markMatchCompleted).not.toHaveBeenCalled();
  });

  it('persists completion metadata when a single-player match is conceded', async () => {
    installFreshIndexedDB();
    const storage = new MatchLogStorage({
      dbName: 'single-player-completion-retention',
      now: () => '2026-11-08T00:00:00.000Z',
      scheduleFrame: () => undefined,
    });
    const interactiveSession = makeInteractiveSession();
    const launch = interactiveSession.getSession();
    const writes = launch.events.map((event) =>
      storage.appendEvent(launch.id, event),
    );
    await storage.flushPendingWrites();
    await Promise.all(writes);
    mockAppendMatchEvent.mockImplementation(storage.appendEvent);
    (matchLogStorage.markMatchCompleted as jest.Mock).mockImplementation(
      storage.markMatchCompleted,
    );

    jest.useFakeTimers().setSystemTime(new Date('2026-10-01T00:00:00.000Z'));
    try {
      interactiveSession.concede(GameSide.Player);
      await settlePersistence();
      await storage.flushPendingWrites();
      await settlePersistence();
      expect(await storage.getMatchMetadata(launch.id)).toEqual(
        expect.objectContaining({
          status: 'completed',
          lastActivity: '2026-10-01T00:00:00.000Z',
        }),
      );
    } finally {
      jest.useRealTimers();
      storage.close();
    }
  });

  it('persists post-launch phase events before a cold reload can recover stale combat state', async () => {
    installFreshIndexedDB();
    const storage = new MatchLogStorage({
      dbName: 'interactive-session-phase-commit-test',
      now: () => '2026-04-30T00:00:00.000Z',
      scheduleFrame: () => undefined,
    });
    const interactiveSession = makeInteractiveSession();
    const launchSession = interactiveSession.getSession();
    const launchWrites = launchSession.events.map((event) =>
      storage.appendEvent(launchSession.id, event),
    );
    await storage.flushPendingWrites();
    await Promise.all(launchWrites);
    mockAppendMatchEvent.mockImplementation(
      (matchId: string, event: IGameEvent) =>
        storage.appendEvent(matchId, event),
    );

    interactiveSession.advancePhase();
    await settlePersistence();
    await storage.flushPendingWrites();

    const liveSession = interactiveSession.getSession();
    const storedEvents = await storage.getEventsForMatch(liveSession.id);
    expect(
      storedEvents.map(({ sequence, type }) => ({ sequence, type })),
    ).toEqual(
      liveSession.events.map(({ sequence, type }) => ({ sequence, type })),
    );
    storage.close();
  });

  it('persists five successful in-memory appends to match log storage by match id and sequence', async () => {
    const records: { matchId: string; sequence: number }[] = [];
    mockAppendMatchEvent.mockImplementation(
      async (matchId: string, event: IGameEvent) => {
        records.push({ matchId, sequence: event.sequence });
        return {
          matchId,
          sequence: event.sequence,
          event,
          savedAt: '2026-04-30T00:00:00.000Z',
        };
      },
    );
    const harness = makeAppendHarness();

    for (const event of makeAppendEvents()) {
      harness.appendEvent(event);
    }
    await settlePersistence();

    expect(harness.session.events).toHaveLength(6);
    expect(records).toEqual(
      Array.from({ length: 5 }, (_, index) => ({
        matchId: APPEND_MATCH_ID,
        sequence: index + 1,
      })),
    );
  });

  it.each(['truncated', 'rewritten'] as const)(
    'rejects a %s same-match history before it can corrupt the persisted suffix',
    async (replacement) => {
      const harness = makeAppendHarness();
      const previous = harness.session;
      const events =
        replacement === 'truncated'
          ? []
          : [
              {
                ...previous.events[0],
                id: 'rewritten-event-id',
              },
            ];

      harness.runtimeContext.setSession({ ...previous, events });
      const [nextEvent] = makeAppendEvents();
      harness.appendEvent({ ...nextEvent, sequence: events.length });
      await settlePersistence();

      expect(mockAppendMatchEvent).not.toHaveBeenCalled();
      expect(harness.hasMatchLogDiverged()).toBe(true);
      expect(mockToast).toHaveBeenCalledWith({
        message: MATCH_LOG_DIVERGENCE_MESSAGE,
        variant: 'error',
      });
    },
  );

  it('keeps the in-memory append when match log persistence rejects and reports the failure', async () => {
    const error = new Error('IndexedDB write failed');
    mockAppendMatchEvent.mockRejectedValueOnce(error);
    const harness = makeAppendHarness();
    const [event] = makeAppendEvents();

    harness.appendEvent(event);
    await settlePersistence();

    expect(harness.session.events).toContain(event);
    expect(consoleErrorSpy).toHaveBeenCalledWith(
      MATCH_LOG_DIVERGENCE_MESSAGE,
      error,
    );
    expect(mockToast).toHaveBeenCalledWith({
      message: MATCH_LOG_DIVERGENCE_MESSAGE,
      variant: 'error',
    });
  });

  it('marks the session match log diverged when persistence rejects', async () => {
    const error = new Error('IndexedDB write failed');
    mockAppendMatchEvent.mockRejectedValueOnce(error);
    const harness = makeAppendHarness();
    const [event] = makeAppendEvents();

    expect(harness.hasMatchLogDiverged()).toBe(false);
    expect(harness.isMatchLogHealthy()).toBe(true);

    harness.appendEvent(event);
    await settlePersistence();

    expect(harness.hasMatchLogDiverged()).toBe(true);
    expect(harness.isMatchLogHealthy()).toBe(false);
    expect(consoleErrorSpy).toHaveBeenCalledWith(
      MATCH_LOG_DIVERGENCE_MESSAGE,
      error,
    );
  });
});
