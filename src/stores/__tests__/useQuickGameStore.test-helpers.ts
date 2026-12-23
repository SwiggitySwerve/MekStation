/**
 * Quick Game Store Tests
 * Tests for useQuickGameStore - quick session mode state management.
 *
 * @spec openspec/changes/add-quick-session-mode/proposal.md
 */

import '@/lib/p2p/localBattleHost';
import { act, renderHook, waitFor } from '@testing-library/react';

import type { IAdaptedUnit } from '@/engine/types';

import { Faction } from '@/constants/scenario/rats';
import * as compendiumAdapter from '@/engine/adapters/CompendiumAdapter';
import { GameEngine } from '@/engine/GameEngine';
import * as recovery from '@/engine/InteractiveSession.persistence';
import { scenarioGenerator } from '@/services/generators';
import { useGameplayStore } from '@/stores/useGameplayStore';
import {
  GameStatus,
  GamePhase,
  GameEventType,
  GameSide,
  type IGameSession,
} from '@/types/gameplay';
import {
  QuickGameStep,
  IQuickGameUnitRequest,
  createQuickGameInstance,
  createQuickGameUnit,
  canStartGame,
  QUICK_GAME_STORAGE_KEY,
} from '@/types/quickgame';
import { Era } from '@/types/temporal/Era';
import {
  createGameSession,
  startGame,
  endGame,
} from '@/utils/gameplay/gameSession';

import { useQuickGameStore } from '../useQuickGameStore';
import * as quickGameHelpers from '../useQuickGameStore.helpers';

jest.mock('../useQuickGameStore.helpers', () => {
  const actual = jest.requireActual<
    typeof import('../useQuickGameStore.helpers')
  >('../useQuickGameStore.helpers');
  return {
    __esModule: true,
    ...actual,
    adaptUnits: (...args: Parameters<typeof actual.adaptUnits>) =>
      actual.adaptUnits(...args),
  };
});

jest.mock('@/engine/adapters/CompendiumAdapter', () => {
  const actual = jest.requireActual<
    typeof import('@/engine/adapters/CompendiumAdapter')
  >('@/engine/adapters/CompendiumAdapter');
  return {
    __esModule: true,
    ...actual,
    adaptUnit: (...args: Parameters<typeof actual.adaptUnit>) =>
      actual.adaptUnit(...args),
  };
});

jest.mock('@/engine/InteractiveSession.persistence', () => {
  const actual = jest.requireActual<
    typeof import('@/engine/InteractiveSession.persistence')
  >('@/engine/InteractiveSession.persistence');
  return {
    __esModule: true,
    ...actual,
    persistInteractiveLaunchRecoveryLog: (
      ...args: Parameters<typeof actual.persistInteractiveLaunchRecoveryLog>
    ) => actual.persistInteractiveLaunchRecoveryLog(...args),
  };
});

// Mock sessionStorage
const mockSessionStorage = (() => {
  let store: Record<string, string> = {};
  return {
    getItem: (key: string) => store[key] || null,
    setItem: (key: string, value: string) => {
      store[key] = value;
    },
    removeItem: (key: string) => {
      delete store[key];
    },
    clear: () => {
      store = {};
    },
  };
})();

Object.defineProperty(window, 'sessionStorage', {
  value: mockSessionStorage,
});

// Sample unit for testing
const sampleUnit: IQuickGameUnitRequest = {
  sourceUnitId: 'atlas-as7-d',
  name: 'Atlas AS7-D',
  chassis: 'Atlas',
  variant: 'AS7-D',
  bv: 1897,
  tonnage: 100,
  gunnery: 4,
  piloting: 5,
  maxArmor: { head: 9, ct: 47 },
  maxStructure: { head: 3, ct: 31 },
};

function setQuickGamePlaying(): void {
  useQuickGameStore.setState(({ game }) => ({
    game: { ...game!, status: GameStatus.Active, step: QuickGameStep.Playing },
  }));
}

describe('Quick Game force admission', () => {
  const modes = [
    'startBattle',
    'startSpectatorMode',
    'startInteractiveSkirmish',
  ] as const;

  function readyGame(step = QuickGameStep.Review) {
    const game = createQuickGameInstance();
    game.step = step;
    game.playerForce = {
      name: 'Player',
      units: [createQuickGameUnit(sampleUnit)],
      totalBV: sampleUnit.bv,
      totalTonnage: sampleUnit.tonnage,
    };
    game.opponentForce = {
      name: 'Opponent',
      units: [createQuickGameUnit(sampleUnit)],
      totalBV: sampleUnit.bv,
      totalTonnage: sampleUnit.tonnage,
    };
    return game;
  }

  beforeEach(() => useQuickGameStore.getState().clearGame());
  afterEach(() => {
    useQuickGameStore.getState().clearGame();
    jest.restoreAllMocks();
  });

  it('refuses an empty opposing force in the public start eligibility predicate', () => {
    const game = readyGame();
    game.scenario = scenarioGenerator.generate({
      playerBV: sampleUnit.bv,
      playerUnitCount: 1,
      difficulty: 1,
      maxModifiers: 0,
      allowNegativeModifiers: false,
      faction: Faction.PIRATES,
      era: Era.LATE_SUCCESSION_WARS,
      seed: 54321,
    });
    game.opponentForce = {
      name: 'Empty',
      units: [],
      totalBV: 0,
      totalTonnage: 0,
    };
    expect(canStartGame(game)).toBe(false);
  });

  describe.each(modes)('%s', (mode) => {
    it.each([
      'empty opponent',
      'empty player',
      'missing opponent',
      'missing game',
    ] as const)(
      'refuses %s before adaptation, engine or recovery writes',
      async (invalid) => {
        const game = readyGame();
        if (invalid === 'empty opponent')
          game.opponentForce = {
            name: 'Empty',
            units: [],
            totalBV: 0,
            totalTonnage: 0,
          };
        if (invalid === 'empty player')
          game.playerForce = {
            name: 'Empty',
            units: [],
            totalBV: 0,
            totalTonnage: 0,
          };
        if (invalid === 'missing opponent') game.opponentForce = null;
        useQuickGameStore.setState({
          game: invalid === 'missing game' ? null : game,
          error: null,
          isLoading: false,
        });
        const before = useQuickGameStore.getState().game;
        const adapt = jest
          .spyOn(quickGameHelpers, 'adaptUnits')
          .mockResolvedValue([]);
        const run = jest
          .spyOn(GameEngine.prototype, 'runToCompletion')
          .mockImplementation(() => {
            throw new Error('Unexpected engine call');
          });
        const interactive = jest
          .spyOn(GameEngine.prototype, 'createInteractiveSession')
          .mockImplementation(() => {
            throw new Error('Unexpected engine call');
          });
        const persist = jest
          .spyOn(recovery, 'persistInteractiveLaunchRecoveryLog')
          .mockResolvedValue(undefined);

        await useQuickGameStore.getState()[mode]();

        expect(adapt).not.toHaveBeenCalled();
        expect(run).not.toHaveBeenCalled();
        expect(interactive).not.toHaveBeenCalled();
        expect(persist).not.toHaveBeenCalled();
        expect(useQuickGameStore.getState().game).toBe(before);
        expect(useQuickGameStore.getState().error).not.toBeNull();
      },
    );

    it('allows a valid force retry from Playing rather than requiring Review', async () => {
      const game = readyGame(QuickGameStep.Playing);
      useQuickGameStore.setState({ game, isLoading: false });
      const engine = new GameEngine({
        seed: 54321,
        mapRadius: 7,
        turnLimit: 1,
      });
      const session = engine.createInteractiveSession([], [], []);
      const adapt = jest
        .spyOn(quickGameHelpers, 'adaptUnits')
        .mockResolvedValue([]);
      const run = jest
        .spyOn(GameEngine.prototype, 'runToCompletion')
        .mockReturnValue(session.getSession());
      const interactive = jest
        .spyOn(GameEngine.prototype, 'createInteractiveSession')
        .mockReturnValue(session);
      const persist = jest
        .spyOn(recovery, 'persistInteractiveLaunchRecoveryLog')
        .mockResolvedValue(undefined);
      jest
        .spyOn(useGameplayStore.getState(), 'setSession')
        .mockImplementation(() => {});
      jest
        .spyOn(useGameplayStore.getState(), 'setInteractiveSession')
        .mockImplementation(() => {});
      jest
        .spyOn(useGameplayStore.getState(), 'setSpectatorMode')
        .mockImplementation(() => {});

      await useQuickGameStore.getState()[mode]();

      expect(adapt).toHaveBeenCalledTimes(2);
      expect(run.mock.calls.length + interactive.mock.calls.length).toBe(1);
      expect(persist).toHaveBeenCalledTimes(mode === 'startBattle' ? 0 : 1);
      expect(useQuickGameStore.getState().error).toBeNull();
    });

    // @spec openspec/specs/quick-session/spec.md (Requirement: Shared
    // Infrastructure — combat uses the same resolution with consistent results)
    // Generated enemies cannot be edited in Quick Game setup, so the opponent
    // advice points at generating the scenario again instead.
    it.each([
      ['player', 'your force', 'Remove or replace it, then try again.'],
      [
        'opponent',
        'the opposing force',
        'Generate the scenario again to draw a different enemy force, then try again.',
      ],
    ] as const)(
      'rejects a %s unit that fails to load before building the game, then retries',
      async (missingSide, sideLabel, advice) => {
        const game = readyGame();
        const missing = {
          ...createQuickGameUnit({
            ...sampleUnit,
            sourceUnitId: 'missing-unit-id',
            name: 'Ghost GH-0',
          }),
        };
        if (missingSide === 'player')
          game.playerForce = {
            ...game.playerForce,
            units: [...game.playerForce.units, missing],
          };
        else
          game.opponentForce = {
            ...game.opponentForce!,
            units: [...game.opponentForce!.units, missing],
          };
        useQuickGameStore.setState({ game, error: null, isLoading: false });
        const before = useQuickGameStore.getState().game;
        let catalogHasUnit = false;
        const lookup = jest
          .spyOn(compendiumAdapter, 'adaptUnit')
          .mockImplementation(async (unitId, options) =>
            unitId === 'missing-unit-id' && !catalogHasUnit
              ? null
              : ({ id: unitId, side: options?.side } as IAdaptedUnit),
          );
        const engine = new GameEngine({
          seed: 54321,
          mapRadius: 7,
          turnLimit: 1,
        });
        const session = engine.createInteractiveSession([], [], []);
        const run = jest
          .spyOn(GameEngine.prototype, 'runToCompletion')
          .mockReturnValue(session.getSession());
        const interactive = jest
          .spyOn(GameEngine.prototype, 'createInteractiveSession')
          .mockReturnValue(session);
        const persist = jest
          .spyOn(recovery, 'persistInteractiveLaunchRecoveryLog')
          .mockResolvedValue(undefined);
        jest
          .spyOn(useGameplayStore.getState(), 'setSession')
          .mockImplementation(() => {});
        jest
          .spyOn(useGameplayStore.getState(), 'setInteractiveSession')
          .mockImplementation(() => {});
        jest
          .spyOn(useGameplayStore.getState(), 'setSpectatorMode')
          .mockImplementation(() => {});

        await useQuickGameStore.getState()[mode]();

        expect(lookup).toHaveBeenCalledWith(
          'missing-unit-id',
          expect.anything(),
        );
        expect(run).not.toHaveBeenCalled();
        expect(interactive).not.toHaveBeenCalled();
        expect(persist).not.toHaveBeenCalled();
        const failed = useQuickGameStore.getState();
        expect(failed.game).toBe(before);
        expect(failed.isLoading).toBe(false);
        expect(failed.error).toBe(
          `Couldn't load 1 unit from ${sideLabel}: Ghost GH-0. ${advice}`,
        );

        catalogHasUnit = true;
        await useQuickGameStore.getState()[mode]();

        expect(run.mock.calls.length + interactive.mock.calls.length).toBe(1);
        const launched = run.mock.calls[0] ?? interactive.mock.calls[0];
        const adaptedIds = [...launched[0], ...launched[1]].map(
          (unit) => unit.id,
        );
        expect(adaptedIds).toEqual([
          ...game.playerForce.units.map((unit) => unit.instanceId),
          ...game.opponentForce!.units.map((unit) => unit.instanceId),
        ]);
        expect(useQuickGameStore.getState().error).toBeNull();
      },
    );
  });
});

describe('Quick Game completion projection equivalence', () => {
  const completedAt = '2026-10-13T06:00:00.000Z';

  beforeEach(() => {
    jest.useFakeTimers().setSystemTime(new Date(completedAt));
    useQuickGameStore.getState().clearGame();
  });

  afterEach(() => {
    jest.restoreAllMocks();
    jest.useRealTimers();
  });

  it.each<[GameStatus, QuickGameStep]>([
    [GameStatus.Setup, QuickGameStep.SelectUnits],
    [GameStatus.Setup, QuickGameStep.Playing],
    [GameStatus.Active, QuickGameStep.Review],
    [GameStatus.Completed, QuickGameStep.Results],
    [GameStatus.Completed, QuickGameStep.Playing],
    [GameStatus.Abandoned, QuickGameStep.Playing],
  ])('rejects endGame from %s/%s without changing state', (status, step) => {
    useQuickGameStore.setState({
      game: { ...createQuickGameInstance(), status, step },
      isDirty: false,
    });
    const before = useQuickGameStore.getState();
    before.endGame('opponent', 'concede');
    expect(useQuickGameStore.getState()).toBe(before);
  });

  it('preserves the first completion when endGame is submitted again', () => {
    useQuickGameStore.setState({
      game: {
        ...createQuickGameInstance(),
        status: GameStatus.Active,
        step: QuickGameStep.Playing,
      },
    });
    useQuickGameStore.getState().endGame('player', 'objective');
    const completed = useQuickGameStore.getState();
    jest.setSystemTime(new Date('2026-10-14T06:00:00.000Z'));
    completed.endGame('opponent', 'concede');
    expect(useQuickGameStore.getState()).toBe(completed);
  });

  it('ignores endGame when no quick game exists', () => {
    useQuickGameStore.getState().clearGame();
    const before = useQuickGameStore.getState();
    before.endGame('player', 'objective');
    expect(useQuickGameStore.getState()).toBe(before);
  });

  it.each(['player', 'opponent', 'draw'] as const)(
    'preserves every existing endGame field for %s',
    (winner) => {
      useQuickGameStore.getState().startNewGame();
      setQuickGamePlaying();
      const before = useQuickGameStore.getState().game!;
      useQuickGameStore.getState().endGame(winner, 'objective');
      expect(useQuickGameStore.getState().game).toEqual({
        ...before,
        status: GameStatus.Completed,
        step: QuickGameStep.Results,
        winner,
        victoryReason: 'objective',
        endedAt: completedAt,
      });
      expect(useQuickGameStore.getState().isDirty).toBe(true);
    },
  );

  it.each([GameSide.Player, GameSide.Opponent, 'draw', null] as const)(
    'preserves auto-resolve completion fields and guards for %s',
    async (winner) => {
      const active = startGame(
        createGameSession(
          {
            mapRadius: 7,
            turnLimit: 30,
            victoryConditions: ['elimination'],
            optionalRules: [],
          },
          [],
          { id: 'projection-equivalence-session' },
        ),
        GameSide.Player,
      );
      const session =
        winner === null ? active : endGame(active, winner, 'objective');
      jest
        .spyOn(GameEngine.prototype, 'runToCompletion')
        .mockReturnValue(session);
      const game = createQuickGameInstance();
      game.playerForce = {
        name: 'Player',
        units: [createQuickGameUnit(sampleUnit)],
        totalBV: sampleUnit.bv,
        totalTonnage: sampleUnit.tonnage,
      };
      game.opponentForce = {
        name: 'Opposition',
        units: [createQuickGameUnit(sampleUnit)],
        totalBV: sampleUnit.bv,
        totalTonnage: sampleUnit.tonnage,
      };
      jest.spyOn(quickGameHelpers, 'adaptUnits').mockResolvedValue([]);
      useQuickGameStore.setState({
        game,
        isLoading: false,
        error: 'old error',
      });
      await useQuickGameStore.getState().startBattle();
      expect(useQuickGameStore.getState().game).toEqual({
        ...game,
        status: GameStatus.Completed,
        step: QuickGameStep.Results,
        winner:
          winner === GameSide.Player
            ? 'player'
            : winner === GameSide.Opponent
              ? 'opponent'
              : 'draw',
        victoryReason:
          session.currentState.result?.reason ?? 'Battle concluded',
        endedAt: completedAt,
        events: session.events,
        turn: session.currentState.turn,
      });
      expect(useQuickGameStore.getState()).toMatchObject({
        isLoading: false,
        error: null,
        isDirty: true,
      });
    },
  );

  it('keeps absent-game guards nonmutating apart from the existing auto-resolve error', async () => {
    const before = useQuickGameStore.getState();
    before.endGame('draw', 'objective');
    expect(useQuickGameStore.getState()).toBe(before);
    await useQuickGameStore.getState().startBattle();
    expect(useQuickGameStore.getState()).toMatchObject({
      game: null,
      error: 'No active game or opponent force',
    });
  });
});

describe('Quick Game recorded tactical completion adoption', () => {
  const startedAt = '2026-10-13T06:00:00.000Z';
  const endedAt = '2026-10-13T06:02:00.000Z';

  function linkedActiveSession(): IGameSession {
    const session = {
      ...startGame(
        createGameSession(
          {
            mapRadius: 7,
            turnLimit: 30,
            victoryConditions: ['elimination'],
            optionalRules: [],
          },
          [],
          { id: 'terminal-session-id' },
        ),
        GameSide.Player,
      ),
      matchId: 'terminal-match-id',
    };
    const game = createQuickGameInstance();
    game.status = GameStatus.Active;
    game.step = QuickGameStep.Playing;
    game.activeTacticalSession = { id: session.matchId, mode: 'interactive' };
    useQuickGameStore.setState({
      game,
      isLoading: false,
      isDirty: false,
      error: null,
    });
    return session;
  }

  beforeEach(() => {
    jest.useFakeTimers().setSystemTime(new Date(startedAt));
    useQuickGameStore.getState().clearGame();
  });

  afterEach(() => jest.useRealTimers());

  it.each([
    [GameSide.Player, 'objective', 'player'],
    [GameSide.Opponent, 'concede', 'opponent'],
    ['draw', 'aborted', 'draw'],
    ['draw', 'destruction', 'draw'],
    [GameSide.Player, 'turn_limit', 'player'],
  ] as const)(
    'atomically preserves recorded %s/%s decisions and terminal timing',
    async (winner, reason, expectedWinner) => {
      const active = linkedActiveSession();
      const game = useQuickGameStore.getState().game!;
      jest.setSystemTime(new Date(endedAt));
      const terminal = endGame(active, winner, reason);
      jest.setSystemTime(new Date('2026-10-13T07:00:00.000Z'));
      const published: unknown[] = [];
      const unsubscribe = useQuickGameStore.subscribe((state) =>
        published.push(state.game),
      );
      useQuickGameStore
        .getState()
        .reconcileTacticalCompletion(game.id, terminal);
      unsubscribe();
      const expected = {
        ...game,
        status: GameStatus.Completed,
        step: QuickGameStep.Results,
        winner: expectedWinner,
        victoryReason: reason,
        endedAt,
        events: terminal.events,
        turn: terminal.currentState.turn,
      };
      expect(useQuickGameStore.getState().game).toEqual(expected);
      expect(published).toEqual([expected]);
      expect(
        useQuickGameStore
          .getState()
          .game?.events.slice(0, active.events.length),
      ).toEqual(active.events);
      expect(useQuickGameStore.getState().game?.startedAt).toBe(startedAt);
      const stored = await useQuickGameStore.persist
        .getOptions()
        .storage!.getItem(QUICK_GAME_STORAGE_KEY);
      expect(stored?.state).toEqual({ game: expected });
      expect(useQuickGameStore.getState().game?.endedAt).toBe(endedAt);
    },
  );

  it('rejects Active input and a foreign completed match without mutation', () => {
    const active = linkedActiveSession();
    const before = useQuickGameStore.getState();
    before.reconcileTacticalCompletion(before.game!.id, active);
    expect(useQuickGameStore.getState()).toBe(before);
    const foreign = {
      ...endGame(active, GameSide.Opponent, 'concede'),
      matchId: 'foreign-match-id',
    };
    before.reconcileTacticalCompletion(before.game!.id, foreign);
    expect(useQuickGameStore.getState()).toBe(before);
  });

  it('rejects terminal state without the agreeing authoritative terminal event', () => {
    const active = linkedActiveSession();
    const terminal = endGame(active, GameSide.Opponent, 'concede');
    const before = useQuickGameStore.getState();
    before.reconcileTacticalCompletion(before.game!.id, {
      ...terminal,
      events: active.events,
    });
    expect(useQuickGameStore.getState()).toBe(before);
    const differentDecision = endGame(active, GameSide.Player, 'objective');
    before.reconcileTacticalCompletion(before.game!.id, {
      ...terminal,
      currentState: differentDecision.currentState,
    });
    expect(useQuickGameStore.getState()).toBe(before);
  });

  it('keeps repeated completion and stale input after Play Again nonmutating', () => {
    const active = linkedActiveSession();
    const game = useQuickGameStore.getState().game!;
    const terminal = endGame(active, GameSide.Opponent, 'concede');
    useQuickGameStore.getState().reconcileTacticalCompletion(game.id, terminal);
    const completed = useQuickGameStore.getState();
    completed.reconcileTacticalCompletion(game.id, terminal);
    expect(useQuickGameStore.getState()).toBe(completed);
    completed.playAgain(false);
    const setup = useQuickGameStore.getState();
    setup.reconcileTacticalCompletion(game.id, terminal);
    expect(useQuickGameStore.getState()).toBe(setup);
    expect(setup.game).toMatchObject({
      status: GameStatus.Setup,
      step: QuickGameStep.SelectUnits,
      activeTacticalSession: null,
      events: [],
    });
  });

  it('does not adopt another quick game even when its tactical link matches', () => {
    const active = linkedActiveSession();
    const before = useQuickGameStore.getState();
    before.reconcileTacticalCompletion(
      'another-quick-game',
      endGame(active, GameSide.Opponent, 'concede'),
    );
    expect(useQuickGameStore.getState()).toBe(before);
  });
});

describe('useQuickGameStore', () => {
  beforeEach(() => {
    // Reset store state before each test
    const { result } = renderHook(() => useQuickGameStore());
    act(() => {
      result.current.clearGame();
    });
    mockSessionStorage.clear();
  });

  describe('Game Lifecycle', () => {
    it('should start with no game', () => {
      const { result } = renderHook(() => useQuickGameStore());
      expect(result.current.game).toBeNull();
      expect(result.current.isLoading).toBe(false);
      expect(result.current.error).toBeNull();
    });

    it('should create a new game with startNewGame', () => {
      const { result } = renderHook(() => useQuickGameStore());

      act(() => {
        result.current.startNewGame();
      });

      expect(result.current.game).not.toBeNull();
      expect(result.current.game?.id).toMatch(/^quick-/);
      expect(result.current.game?.status).toBe(GameStatus.Setup);
      expect(result.current.game?.step).toBe(QuickGameStep.SelectUnits);
      expect(result.current.game?.playerForce.units).toHaveLength(0);
      expect(result.current.isDirty).toBe(true);
    });

    it('should clear game with clearGame', () => {
      const { result } = renderHook(() => useQuickGameStore());

      act(() => {
        result.current.startNewGame();
      });

      expect(result.current.game).not.toBeNull();

      act(() => {
        result.current.clearGame();
      });

      expect(result.current.game).toBeNull();
      expect(result.current.isDirty).toBe(false);
    });

    it('should reject starting an incomplete game', () => {
      const { result } = renderHook(() => useQuickGameStore());

      act(() => {
        result.current.startNewGame();
      });

      let didStart = true;
      act(() => {
        didStart = result.current.startGame();
      });

      expect(didStart).toBe(false);
      expect(result.current.error).toBe('Cannot start game - setup incomplete');
      expect(result.current.game?.status).toBe(GameStatus.Setup);
      expect(result.current.game?.step).toBe(QuickGameStep.SelectUnits);
    });
  });

  describe('Unit Management', () => {
    it('should add unit to player force', () => {
      const { result } = renderHook(() => useQuickGameStore());

      act(() => {
        result.current.startNewGame();
        result.current.addUnit(sampleUnit);
      });

      expect(result.current.game?.playerForce.units).toHaveLength(1);
      expect(result.current.game?.playerForce.units[0].name).toBe(
        'Atlas AS7-D',
      );
      expect(result.current.game?.playerForce.units[0].bv).toBe(1897);
      expect(result.current.game?.playerForce.totalBV).toBe(1897);
      expect(result.current.game?.playerForce.totalTonnage).toBe(100);
    });

    it('should generate unique instance IDs for units', () => {
      const { result } = renderHook(() => useQuickGameStore());

      act(() => {
        result.current.startNewGame();
        result.current.addUnit(sampleUnit);
        result.current.addUnit(sampleUnit);
      });

      const units = result.current.game?.playerForce.units ?? [];
      expect(units).toHaveLength(2);
      expect(units[0].instanceId).not.toBe(units[1].instanceId);
    });

    it('should remove unit from player force', () => {
      const { result } = renderHook(() => useQuickGameStore());

      act(() => {
        result.current.startNewGame();
        result.current.addUnit(sampleUnit);
      });

      const instanceId = result.current.game?.playerForce.units[0].instanceId;

      act(() => {
        result.current.removeUnit(instanceId!);
      });

      expect(result.current.game?.playerForce.units).toHaveLength(0);
      expect(result.current.game?.playerForce.totalBV).toBe(0);
    });

    it('should update unit skills', () => {
      const { result } = renderHook(() => useQuickGameStore());

      act(() => {
        result.current.startNewGame();
        result.current.addUnit(sampleUnit);
      });

      const instanceId = result.current.game?.playerForce.units[0].instanceId;

      act(() => {
        result.current.updateUnitSkills(instanceId!, 3, 4);
      });

      expect(result.current.game?.playerForce.units[0].gunnery).toBe(3);
      expect(result.current.game?.playerForce.units[0].piloting).toBe(4);
    });

    it('should set error when adding unit without game', () => {
      const { result } = renderHook(() => useQuickGameStore());

      act(() => {
        result.current.addUnit(sampleUnit);
      });

      expect(result.current.error).toBe('No active game');
    });
  });

  describe('Scenario Configuration', () => {
    it('should update scenario config', () => {
      const { result } = renderHook(() => useQuickGameStore());

      act(() => {
        result.current.startNewGame();
        result.current.setScenarioConfig({ difficulty: 1.5 });
      });

      expect(result.current.game?.scenarioConfig.difficulty).toBe(1.5);
    });

    it('should merge config updates', () => {
      const { result } = renderHook(() => useQuickGameStore());

      act(() => {
        result.current.startNewGame();
        result.current.setScenarioConfig({ difficulty: 1.5 });
        result.current.setScenarioConfig({ modifierCount: 3 });
      });

      expect(result.current.game?.scenarioConfig.difficulty).toBe(1.5);
      expect(result.current.game?.scenarioConfig.modifierCount).toBe(3);
    });

    it('should generate scenario with OpFor', async () => {
      const { result } = renderHook(() => useQuickGameStore());

      act(() => {
        result.current.startNewGame();
        result.current.addUnit(sampleUnit);
      });

      act(() => {
        result.current.generateScenario();
      });

      // Wait for async scenario generation to complete
      await waitFor(() => {
        expect(result.current.isLoading).toBe(false);
      });

      expect(result.current.game?.scenario).not.toBeNull();
      expect(result.current.game?.opponentForce).not.toBeNull();
      expect(result.current.game?.opponentForce?.units.length).toBeGreaterThan(
        0,
      );
      expect(
        result.current.game?.opponentForce?.units.every(
          (unit) =>
            unit.sourceUnitId === unit.sourceUnitId.toLowerCase() &&
            /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(unit.sourceUnitId),
        ),
      ).toBe(true);
      expect(result.current.isLoading).toBe(false);
      expect(result.current.error).toBeNull();
    });
  });

  describe('Step Navigation', () => {
    it.each([
      QuickGameStep.Review,
      QuickGameStep.Playing,
      QuickGameStep.Results,
      // Session storage can contain a step from an incompatible client.
      'unknown_step' as QuickGameStep,
    ])('does not advance or mutate state from %s', (step) => {
      const game = { ...createQuickGameInstance(), step };
      act(() => {
        useQuickGameStore.setState({
          game,
          isDirty: false,
          error: 'Keep error',
        });
      });
      const before = useQuickGameStore.getState();

      act(() => before.nextStep());

      expect(useQuickGameStore.getState()).toBe(before);
    });

    it('does not advance without a game', () => {
      act(() => useQuickGameStore.setState({ game: null }));
      const before = useQuickGameStore.getState();

      act(() => before.nextStep());

      expect(useQuickGameStore.getState()).toBe(before);
    });

    it('advances from scenario configuration to review', () => {
      act(() => {
        useQuickGameStore.setState({
          game: {
            ...createQuickGameInstance(),
            step: QuickGameStep.ConfigureScenario,
          },
          error: 'Previous error',
        });
      });

      act(() => useQuickGameStore.getState().nextStep());

      expect(useQuickGameStore.getState().game?.step).toBe(
        QuickGameStep.Review,
      );
      expect(useQuickGameStore.getState().error).toBeNull();
    });

    it('should advance to next step', () => {
      const { result } = renderHook(() => useQuickGameStore());

      act(() => {
        result.current.startNewGame();
        result.current.addUnit(sampleUnit);
      });

      expect(result.current.game?.step).toBe(QuickGameStep.SelectUnits);

      act(() => {
        result.current.nextStep();
      });

      expect(result.current.game?.step).toBe(QuickGameStep.ConfigureScenario);
    });

    it('should not advance if no units selected', () => {
      const { result } = renderHook(() => useQuickGameStore());

      act(() => {
        result.current.startNewGame();
        result.current.nextStep();
      });

      expect(result.current.game?.step).toBe(QuickGameStep.SelectUnits);
      expect(result.current.error).toBe('Add at least one unit to continue');
    });

    it('should go back to previous step', () => {
      const { result } = renderHook(() => useQuickGameStore());

      act(() => {
        result.current.startNewGame();
        result.current.addUnit(sampleUnit);
        result.current.nextStep();
      });

      expect(result.current.game?.step).toBe(QuickGameStep.ConfigureScenario);

      act(() => {
        result.current.previousStep();
      });

      expect(result.current.game?.step).toBe(QuickGameStep.SelectUnits);
    });

    it('should not go before first step', () => {
      const { result } = renderHook(() => useQuickGameStore());

      act(() => {
        result.current.startNewGame();
        result.current.previousStep();
      });

      expect(result.current.game?.step).toBe(QuickGameStep.SelectUnits);
    });
  });

  describe('Game Control', () => {
    it('should end game with winner', () => {
      const { result } = renderHook(() => useQuickGameStore());

      act(() => {
        result.current.startNewGame();
        setQuickGamePlaying();
      });

      act(() => {
        result.current.endGame('player', 'destruction');
      });

      expect(result.current.game?.status).toBe(GameStatus.Completed);
      expect(result.current.game?.step).toBe(QuickGameStep.Results);
      expect(result.current.game?.winner).toBe('player');
      expect(result.current.game?.victoryReason).toBe('destruction');
      expect(result.current.game?.endedAt).not.toBeNull();
    });

    it('should record game events', () => {
      const { result } = renderHook(() => useQuickGameStore());

      act(() => {
        result.current.startNewGame();
      });

      const mockEvent = {
        id: 'event-1',
        gameId: result.current.game!.id,
        sequence: 1,
        timestamp: new Date().toISOString(),
        type: GameEventType.GameStarted,
        turn: 1,
        phase: GamePhase.Initiative,
        payload: {},
      };

      act(() => {
        result.current.recordEvent(mockEvent);
      });

      expect(result.current.game?.events).toHaveLength(1);
      expect(result.current.game?.events[0].id).toBe('event-1');
    });
  });

  describe('Play Again', () => {
    it('should reset game keeping units', () => {
      const { result } = renderHook(() => useQuickGameStore());

      act(() => {
        result.current.startNewGame();
        result.current.addUnit(sampleUnit);
        result.current.setScenarioConfig({ difficulty: 1.5 });
        setQuickGamePlaying();
        result.current.endGame('player', 'destruction');
      });

      const originalId = result.current.game?.id;

      act(() => {
        result.current.playAgain(false); // Keep units
      });

      expect(result.current.game?.id).not.toBe(originalId);
      expect(result.current.game?.status).toBe(GameStatus.Setup);
      expect(result.current.game?.step).toBe(QuickGameStep.SelectUnits);
      expect(result.current.game?.playerForce.units).toHaveLength(1);
      expect(result.current.game?.scenarioConfig.difficulty).toBe(1.5);
      expect(result.current.game?.winner).toBeNull();
    });

    it('should reset game with fresh units', () => {
      const { result } = renderHook(() => useQuickGameStore());

      act(() => {
        result.current.startNewGame();
        result.current.addUnit(sampleUnit);
        setQuickGamePlaying();
        result.current.endGame('opponent', 'destruction');
      });

      act(() => {
        result.current.playAgain(true); // Reset units
      });

      expect(result.current.game?.playerForce.units).toHaveLength(0);
    });
  });

  describe('Error Handling', () => {
    it('should clear error', () => {
      const { result } = renderHook(() => useQuickGameStore());

      act(() => {
        result.current.addUnit(sampleUnit); // Will set error
      });

      expect(result.current.error).not.toBeNull();

      act(() => {
        result.current.clearError();
      });

      expect(result.current.error).toBeNull();
    });
  });
});

describe('Event Tracking and Replay', () => {
  it('should record multiple events in order', () => {
    const { result } = renderHook(() => useQuickGameStore());

    act(() => {
      result.current.startNewGame();
    });

    const gameId = result.current.game!.id;

    // Record multiple events
    const events = [
      {
        id: 'event-1',
        gameId,
        sequence: 1,
        timestamp: new Date().toISOString(),
        type: GameEventType.GameCreated,
        turn: 0,
        phase: GamePhase.Initiative,
        payload: {},
      },
      {
        id: 'event-2',
        gameId,
        sequence: 2,
        timestamp: new Date().toISOString(),
        type: GameEventType.GameStarted,
        turn: 1,
        phase: GamePhase.Initiative,
        payload: {},
      },
      {
        id: 'event-3',
        gameId,
        sequence: 3,
        timestamp: new Date().toISOString(),
        type: GameEventType.TurnStarted,
        turn: 1,
        phase: GamePhase.Initiative,
        payload: {},
      },
    ];

    act(() => {
      events.forEach((event) => result.current.recordEvent(event));
    });

    expect(result.current.game?.events).toHaveLength(3);
    expect(result.current.game?.events[0].sequence).toBe(1);
    expect(result.current.game?.events[1].sequence).toBe(2);
    expect(result.current.game?.events[2].sequence).toBe(3);
  });

  it('should preserve events after game ends', () => {
    const { result } = renderHook(() => useQuickGameStore());

    act(() => {
      result.current.startNewGame();
    });

    const gameId = result.current.game!.id;

    // Record an event
    act(() => {
      result.current.recordEvent({
        id: 'event-1',
        gameId,
        sequence: 1,
        timestamp: new Date().toISOString(),
        type: GameEventType.GameStarted,
        turn: 1,
        phase: GamePhase.Initiative,
        payload: {},
      });
    });

    // End the game
    act(() => {
      setQuickGamePlaying();
      result.current.endGame('player', 'elimination');
    });

    // Events should still be there
    expect(result.current.game?.events).toHaveLength(1);
    expect(result.current.game?.status).toBe(GameStatus.Completed);
  });

  it('should clear events when starting a new game', () => {
    const { result } = renderHook(() => useQuickGameStore());

    act(() => {
      result.current.startNewGame();
    });

    const gameId = result.current.game!.id;

    // Record events
    act(() => {
      result.current.recordEvent({
        id: 'event-1',
        gameId,
        sequence: 1,
        timestamp: new Date().toISOString(),
        type: GameEventType.GameStarted,
        turn: 1,
        phase: GamePhase.Initiative,
        payload: {},
      });
    });

    expect(result.current.game?.events).toHaveLength(1);

    // Start a new game
    act(() => {
      result.current.startNewGame();
    });

    // New game should have no events
    expect(result.current.game?.events).toHaveLength(0);
  });

  it('should clear events on playAgain', () => {
    const { result } = renderHook(() => useQuickGameStore());

    act(() => {
      result.current.startNewGame();
      result.current.addUnit(sampleUnit);
    });

    const gameId = result.current.game!.id;

    // Record events and end game
    act(() => {
      result.current.recordEvent({
        id: 'event-1',
        gameId,
        sequence: 1,
        timestamp: new Date().toISOString(),
        type: GameEventType.GameStarted,
        turn: 1,
        phase: GamePhase.Initiative,
        payload: {},
      });
      setQuickGamePlaying();
      result.current.endGame('player', 'elimination');
    });

    expect(result.current.game?.events).toHaveLength(1);

    // Play again
    act(() => {
      result.current.playAgain(false);
    });

    // New game instance should have no events
    expect(result.current.game?.events).toHaveLength(0);
    expect(result.current.game?.id).not.toBe(gameId);
  });
});

describe('Session Persistence Cleanup', () => {
  it('should clear game state from session storage on clearGame', () => {
    const { result } = renderHook(() => useQuickGameStore());

    act(() => {
      result.current.startNewGame();
      result.current.addUnit(sampleUnit);
    });

    // Verify game exists
    expect(result.current.game).not.toBeNull();

    // Clear the game
    act(() => {
      result.current.clearGame();
    });

    // Game should be null
    expect(result.current.game).toBeNull();

    // Check that session storage is cleared
    // The zustand persist middleware will update the storage
    const storedData = mockSessionStorage.getItem('mekstation-quick-game');
    if (storedData) {
      const parsed = JSON.parse(storedData) as { state?: { game: unknown } };
      expect(parsed.state?.game).toBeNull();
    }
  });

  it('should not persist game state after explicit clear', () => {
    const { result: result1 } = renderHook(() => useQuickGameStore());

    act(() => {
      result1.current.startNewGame();
      result1.current.addUnit(sampleUnit);
    });

    // Clear the game
    act(() => {
      result1.current.clearGame();
    });

    // Create a new hook instance (simulating page refresh)
    const { result: result2 } = renderHook(() => useQuickGameStore());

    // Should not have a game
    expect(result2.current.game).toBeNull();
  });

  it('should have independent game instances', () => {
    const { result } = renderHook(() => useQuickGameStore());

    // Create first game
    act(() => {
      result.current.startNewGame();
    });
    const firstGameId = result.current.game?.id;

    // Create second game
    act(() => {
      result.current.startNewGame();
    });
    const secondGameId = result.current.game?.id;

    // IDs should be different
    expect(firstGameId).not.toBe(secondGameId);
  });
});

describe('Quick Game Helper Functions', () => {
  describe('createQuickGameInstance', () => {
    it('should create valid instance', () => {
      const instance = createQuickGameInstance();

      expect(instance.id).toMatch(/^quick-/);
      expect(instance.status).toBe(GameStatus.Setup);
      expect(instance.step).toBe(QuickGameStep.SelectUnits);
      expect(instance.playerForce.units).toHaveLength(0);
      expect(instance.opponentForce).toBeNull();
      expect(instance.scenario).toBeNull();
      expect(instance.events).toHaveLength(0);
      expect(instance.winner).toBeNull();
      expect(instance.startedAt).toBeDefined();
      expect(instance.endedAt).toBeNull();
    });

    it('should create unique IDs', () => {
      const instance1 = createQuickGameInstance();
      const instance2 = createQuickGameInstance();

      expect(instance1.id).not.toBe(instance2.id);
    });
  });
});
