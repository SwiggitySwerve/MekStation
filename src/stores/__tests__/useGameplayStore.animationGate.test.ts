import type { InteractiveSession } from '@/engine/GameEngine';

import { useAnimationQueue } from '@/stores/useAnimationQueue';
import { useGameplayStore } from '@/stores/useGameplayStore';
import { loadSessionLogic } from '@/stores/useGameplayStore.session';
import {
  GamePhase,
  GameSide,
  GameStatus,
  Facing,
  GameEventType,
  LockState,
  MovementType,
  type IGameSession,
} from '@/types/gameplay';

/** `lockState`: a phase only advances once every unit has acted. */
function buildInteractiveSession(
  lockState = LockState.Locked,
  gameId = 'game-1',
): {
  readonly calls: { advancePhase: number };
  readonly interactiveSession: InteractiveSession;
  readonly session: IGameSession;
} {
  const calls = { advancePhase: 0 };
  const session: IGameSession = {
    id: gameId,
    createdAt: '',
    updatedAt: '',
    config: {
      mapRadius: 5,
      turnLimit: 0,
      victoryConditions: [],
      optionalRules: [],
    },
    units: [
      {
        id: 'unit-a',
        name: 'Unit A',
        side: GameSide.Player,
        unitRef: 'unit-a',
        pilotRef: 'pilot-a',
        gunnery: 4,
        piloting: 5,
      },
    ],
    events: [],
    currentState: {
      gameId,
      status: GameStatus.Active,
      turn: 1,
      phase: GamePhase.Movement,
      activationIndex: 0,
      units: {
        'unit-a': {
          id: 'unit-a',
          side: GameSide.Player,
          position: { q: 0, r: 0 },
          facing: Facing.North,
          heat: 0,
          movementThisTurn: MovementType.Stationary,
          hexesMovedThisTurn: 0,
          armor: {},
          structure: {},
          destroyedLocations: [],
          destroyedEquipment: [],
          ammo: {},
          pilotWounds: 0,
          pilotConscious: true,
          destroyed: false,
          lockState,
        },
      },
      turnEvents: [],
    },
  };
  const interactiveSession = {
    advancePhase: () => {
      calls.advancePhase += 1;
    },
    getSession: () => session,
    getState: () => session.currentState,
    getUnitWeapons: () => [],
    hasUnitWeaponRoster: () => false,
    isGameOver: () => false,
  } as unknown as InteractiveSession;

  return { calls, interactiveSession, session };
}

describe('useGameplayStore animation gate', () => {
  beforeEach(() => {
    useGameplayStore.getState().reset();
    useAnimationQueue.getState().reset();
    setReducedMotion(false);
  });

  afterEach(() => {
    useGameplayStore.getState().reset();
    useAnimationQueue.getState().reset();
    setReducedMotion(false);
  });

  it('defers phase advancement until queued attack effects drain', () => {
    const { calls, interactiveSession, session } = buildInteractiveSession();
    useGameplayStore.setState({ interactiveSession, session });
    useAnimationQueue.getState().enqueue({
      id: 'effect-ppc',
      mapId: 'map-1',
      kind: 'effect',
    });

    expect(useAnimationQueue.getState().isActive).toBe(true);

    useGameplayStore.getState().advanceInteractivePhase();

    expect(calls.advancePhase).toBe(0);

    useAnimationQueue.getState().complete('effect-ppc');

    expect(useAnimationQueue.getState().isActive).toBe(false);
    expect(calls.advancePhase).toBe(1);
  });

  it('waits for sequential queued movement animations to fully drain', () => {
    const { calls, interactiveSession, session } = buildInteractiveSession();
    useGameplayStore.setState({ interactiveSession, session });
    useAnimationQueue.getState().enqueue({
      id: 'move-a',
      mapId: 'map-1',
      unitId: 'unit-a',
      kind: 'movement',
      path: [
        { q: 0, r: 0 },
        { q: 1, r: 0 },
      ],
    });
    useAnimationQueue.getState().enqueue({
      id: 'move-b',
      mapId: 'map-1',
      unitId: 'unit-b',
      kind: 'movement',
      path: [
        { q: 0, r: 0 },
        { q: 1, r: 0 },
      ],
    });

    useGameplayStore.getState().advanceInteractivePhase();

    expect(calls.advancePhase).toBe(0);

    useAnimationQueue.getState().complete('move-a');

    expect(calls.advancePhase).toBe(0);
    expect(useAnimationQueue.getState().active.map((item) => item.id)).toEqual([
      'move-b',
    ]);

    useAnimationQueue.getState().complete('move-b');

    expect(calls.advancePhase).toBe(1);
  });

  it('advances at once while only cosmetic AI tweens are running or queued', () => {
    const { calls, interactiveSession, session } = buildInteractiveSession();
    useGameplayStore.setState({ interactiveSession, session });
    const aiTween = (id: string) => ({
      id,
      mapId: 'map-1',
      unitId: 'ai-1',
      kind: 'movement' as const,
      path: [
        { q: 3, r: 0 },
        { q: 4, r: 0 },
      ],
      holdsPhaseAdvance: false,
    });
    useAnimationQueue.getState().enqueue(aiTween('ai-move-1'));
    // Same unit, so this one waits in the queue behind the first.
    useAnimationQueue.getState().enqueue(aiTween('ai-move-2'));
    expect(useAnimationQueue.getState().queue).toHaveLength(1);

    useGameplayStore.getState().advanceInteractivePhase();

    expect(calls.advancePhase).toBe(1);
  });

  it('skips the phase at once while only a cosmetic AI tween runs', () => {
    const { calls, interactiveSession, session } = buildInteractiveSession();
    useGameplayStore.setState({ interactiveSession, session });
    useAnimationQueue.getState().enqueue({
      id: 'ai-move',
      mapId: 'map-1',
      unitId: 'ai-1',
      kind: 'movement',
      path: [
        { q: 3, r: 0 },
        { q: 4, r: 0 },
      ],
      holdsPhaseAdvance: false,
    });

    useGameplayStore.getState().skipPhase();

    expect(calls.advancePhase).toBe(1);
  });

  it('a real movement commit holds the advance and pre-empts an AI tween on its path', () => {
    const built = buildInteractiveSession(LockState.Planning);
    let current = built.session;
    const path = [
      { q: 0, r: 0 },
      { q: 1, r: 0 },
    ];
    const interactiveSession = {
      ...built.interactiveSession,
      getSession: () => current,
      getState: () => current.currentState,
      applyMovement: () => {
        current = {
          ...current,
          currentState: {
            ...current.currentState,
            units: {
              'unit-a': {
                ...current.currentState.units['unit-a'],
                lockState: LockState.Locked,
              },
            },
          },
          events: [
            ...current.events,
            {
              id: 'declared-1',
              gameId: 'game-1',
              sequence: 1,
              timestamp: '',
              type: GameEventType.MovementDeclared,
              turn: 1,
              phase: GamePhase.Movement,
              payload: {
                unitId: 'unit-a',
                from: path[0],
                to: path[1],
                facing: Facing.North,
                movementType: MovementType.Walk,
                mode: MovementType.Walk,
                path,
              },
            },
          ],
        } as IGameSession;
      },
    } as unknown as InteractiveSession;
    // Select first: selecting a unit clears any draft plan.
    useGameplayStore.setState({
      interactiveSession,
      session: current,
      ui: { ...useGameplayStore.getState().ui, selectedUnitId: 'unit-a' },
    });
    useGameplayStore.getState().setPlannedMovement({
      unitId: 'unit-a',
      destination: path[1],
      facing: Facing.North,
      movementType: MovementType.Walk,
      path,
    });
    useAnimationQueue.getState().enqueue({
      id: 'ai-move',
      mapId: 'game-1',
      unitId: 'ai-1',
      kind: 'movement',
      path: [
        { q: 1, r: 0 },
        { q: 2, r: 0 },
      ],
      holdsPhaseAdvance: false,
    });

    useGameplayStore.getState().commitPlannedMovement();

    expect(useAnimationQueue.getState().active.map((item) => item.id)).toEqual([
      'movement-declared-1',
    ]);

    useGameplayStore.getState().advanceInteractivePhase();
    expect(built.calls.advancePhase).toBe(0);

    useAnimationQueue.getState().complete('movement-declared-1');
    expect(built.calls.advancePhase).toBe(1);
  });

  it('bypasses the gate when reduced motion is enabled', () => {
    setReducedMotion(true);
    const { calls, interactiveSession, session } = buildInteractiveSession();
    useGameplayStore.setState({ interactiveSession, session });
    useAnimationQueue.getState().enqueue({
      id: 'move-a',
      mapId: 'map-1',
      unitId: 'unit-a',
      kind: 'movement',
      path: [
        { q: 0, r: 0 },
        { q: 1, r: 0 },
      ],
    });

    useGameplayStore.getState().advanceInteractivePhase();

    expect(calls.advancePhase).toBe(1);
  });

  describe('a press that waits', () => {
    const playEffect = () =>
      useAnimationQueue
        .getState()
        .enqueue({ id: 'effect', mapId: 'game-1', kind: 'effect' });
    const endEffect = () => useAnimationQueue.getState().complete('effect');
    const store = () => useGameplayStore.getState();

    /** On the board, a battle whose advance leads from `phase` to `next`. */
    function openBattle(phase = GamePhase.Heat, next = GamePhase.End) {
      const built = buildInteractiveSession();
      let current = built.session;
      const change = (state: Partial<IGameSession['currentState']>) => {
        current = {
          ...current,
          currentState: { ...current.currentState, ...state },
        };
      };
      change({ phase });
      const battle = {
        ...built.interactiveSession,
        advancePhase: () => {
          built.calls.advancePhase += 1;
          change({ phase: next });
        },
        getSession: () => current,
        getState: () => current.currentState,
      } as unknown as InteractiveSession;
      useGameplayStore.setState({
        interactiveSession: battle,
        session: current,
      });
      return { calls: built.calls, change, session: () => current };
    }

    it('runs once however often it is pressed', () => {
      const { calls } = openBattle(GamePhase.Heat, GamePhase.Heat);
      playEffect();
      store().advanceInteractivePhase();
      store().advanceInteractivePhase();
      store().skipPhase();
      endEffect();
      expect(calls.advancePhase).toBe(1);
    });

    it('ignores a completion callback replaced by an earlier listener', () => {
      const { calls } = openBattle(GamePhase.Heat, GamePhase.Heat);
      playEffect();
      const unsubscribe = useAnimationQueue.getState().onComplete(() => {
        unsubscribe();
        store().advanceInteractivePhase();
      });
      store().advanceInteractivePhase();
      endEffect();
      expect(calls.advancePhase).toBe(1);
    });

    it('keeps the new wait when an earlier reset callback arrives late', () => {
      const { calls } = openBattle(GamePhase.Heat, GamePhase.Heat);
      playEffect();
      store().advanceInteractivePhase();
      const unsubscribe = useAnimationQueue.subscribe(({ isActive }) => {
        if (isActive) return;
        unsubscribe();
        playEffect();
        store().advanceInteractivePhase();
      });
      useAnimationQueue.getState().reset();
      expect(calls.advancePhase).toBe(0);
      setReducedMotion(true);
      store().advanceInteractivePhase();
      expect(calls.advancePhase).toBe(1);
      setReducedMotion(false);
      endEffect();
      expect(calls.advancePhase).toBe(1);
    });

    it('does nothing once the battle is over or the queue was reset', () => {
      const over = openBattle();
      playEffect();
      store().advanceInteractivePhase();
      over.change({ status: GameStatus.Completed });
      endEffect();
      expect(over.calls.advancePhase).toBe(0);

      const { calls } = openBattle();
      playEffect();
      store().advanceInteractivePhase();
      useAnimationQueue.getState().reset();
      playEffect();
      endEffect();
      expect(calls.advancePhase).toBe(0);

      playEffect();
      store().advanceInteractivePhase();
      endEffect();
      expect(calls.advancePhase).toBe(1);
    });

    it.each(['advanceInteractivePhase', 'skipPhase'] as const)(
      '%s leaves the battle that replaced its own on the board',
      (press) => {
        const left = openBattle();
        playEffect();
        store()[press]();
        const next = openBattle();
        endEffect();
        expect(left.calls.advancePhase).toBe(0);
        expect(next.calls.advancePhase).toBe(0);
        expect(store().session).toBe(next.session());
      },
    );

    it.each(['advanceInteractivePhase', 'skipPhase'] as const)(
      '%s cannot advance the old battle or strand a new load when the map closes',
      async (press) => {
        const left = openBattle();
        playEffect();
        store()[press]();
        const next = buildInteractiveSession(LockState.Locked, 'game-2');
        const recover = async () => next.interactiveSession;
        const loading = loadSessionLogic(
          next.session.id,
          useGameplayStore.getState,
          useGameplayStore.setState,
          recover,
          recover,
        );
        expect(store().isLoading).toBe(true);
        endEffect();
        await loading;
        expect(left.calls.advancePhase).toBe(0);
        expect(store().session).toBe(next.session);
        expect(store().isLoading).toBe(false);
        expect(store().error).toBeNull();
      },
    );

    it('retires the press even when the same battle returns before the animation ends', () => {
      const left = openBattle();
      playEffect();
      store().skipPhase();
      store().setSession({ ...left.session(), id: 'game-2' });
      store().setSession(left.session());
      endEffect();
      expect(left.calls.advancePhase).toBe(0);
    });

    it('ignores a new press on the old engine while the visible battle changes', () => {
      const left = openBattle();
      useGameplayStore.setState({ isLoading: true });
      store().advanceInteractivePhase();
      const next = { ...left.session(), id: 'game-2' };
      store().setSession(next);
      store().skipPhase();
      expect(left.calls.advancePhase).toBe(0);
      expect(store().session).toBe(next);
    });

    it('keeps the press across a refresh of this battle', () => {
      const left = openBattle();
      playEffect();
      store().skipPhase();
      store().setSession({ ...left.session() });
      endEffect();
      expect(left.calls.advancePhase).toBe(1);
    });

    it('does not bring back a battle the store has closed', () => {
      const { calls } = openBattle();
      playEffect();
      store().skipPhase();
      store().reset();
      endEffect();
      expect(calls.advancePhase).toBe(0);
      expect(store().session).toBeNull();
    });

    it('does not end the phase after the one it was pressed in', () => {
      const { calls, change } = openBattle(GamePhase.Heat);
      playEffect();
      store().advanceInteractivePhase();
      change({ phase: GamePhase.End });
      endEffect();
      expect(calls.advancePhase).toBe(0);
    });

    it('gives way to a press for the battle now on the board', () => {
      const left = openBattle();
      playEffect();
      store().advanceInteractivePhase();
      const next = openBattle();
      store().advanceInteractivePhase();
      endEffect();
      expect(left.calls.advancePhase).toBe(0);
      expect(next.calls.advancePhase).toBe(1);
    });

    it('is gone for good once another press replaced it', () => {
      const first = openBattle(GamePhase.Heat, GamePhase.Heat);
      const firstBoard = useGameplayStore.getState();
      playEffect();
      store().advanceInteractivePhase();
      const second = openBattle();
      store().advanceInteractivePhase();
      // The very battle of the first press, in the phase it was pressed in.
      useGameplayStore.setState({
        interactiveSession: firstBoard.interactiveSession,
        session: firstBoard.session,
      });
      endEffect();
      expect(first.calls.advancePhase).toBe(0);
      expect(second.calls.advancePhase).toBe(0);

      playEffect();
      store().advanceInteractivePhase();
      endEffect();
      expect(first.calls.advancePhase).toBe(1);
    });

    it.each(['advanceInteractivePhase', 'skipPhase'] as const)(
      '%s without a wait takes the place of one that waits, even if the phase stays',
      (press) => {
        const { calls } = openBattle(GamePhase.Heat, GamePhase.Heat);
        playEffect();
        store()[press]();
        setReducedMotion(true);
        store()[press]();
        expect(calls.advancePhase).toBe(1);
        endEffect();
        expect(calls.advancePhase).toBe(1);
      },
    );

    it('keeps one wait at a time, whatever was pressed before', () => {
      const { calls, change } = openBattle(GamePhase.Heat, GamePhase.Heat);
      playEffect();
      store().advanceInteractivePhase();
      change({ turn: 2 });
      store().advanceInteractivePhase();
      change({ turn: 1 });
      store().skipPhase();
      store().skipPhase();
      endEffect();
      expect(calls.advancePhase).toBe(1);
    });

    it('does not run again after a press that need not wait', () => {
      const { calls } = openBattle();
      playEffect();
      store().advanceInteractivePhase();
      setReducedMotion(true);
      store().advanceInteractivePhase();
      expect(calls.advancePhase).toBe(1);
      endEffect();
      expect(calls.advancePhase).toBe(1);
    });
  });
});

function setReducedMotion(matches: boolean): void {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    value: jest.fn((query: string) => {
      return {
        matches: query === '(prefers-reduced-motion: reduce)' ? matches : false,
        media: query,
        onchange: null,
        addListener: jest.fn(),
        removeListener: jest.fn(),
        addEventListener: jest.fn(),
        removeEventListener: jest.fn(),
        dispatchEvent: jest.fn(),
      } as MediaQueryList;
    }),
  });
}
