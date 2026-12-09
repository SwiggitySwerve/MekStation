import type { InteractiveSession } from '@/engine/GameEngine';

import { useAnimationQueue } from '@/stores/useAnimationQueue';
import { useGameplayStore } from '@/stores/useGameplayStore';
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

function buildInteractiveSession(): {
  readonly calls: { advancePhase: number };
  readonly interactiveSession: InteractiveSession;
  readonly session: IGameSession;
} {
  const calls = { advancePhase: 0 };
  const session: IGameSession = {
    id: 'game-1',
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
      gameId: 'game-1',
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
          lockState: LockState.Planning,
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

  it('defers phase advancement until the animation queue drains', () => {
    const { calls, interactiveSession, session } = buildInteractiveSession();
    useGameplayStore.setState({ interactiveSession, session });
    useAnimationQueue.getState().enqueue({
      id: 'move-a',
      mapId: 'map-1',
      unitId: 'unit-a',
      path: [
        { q: 0, r: 0 },
        { q: 1, r: 0 },
      ],
    });

    useGameplayStore.getState().advanceInteractivePhase();

    expect(calls.advancePhase).toBe(0);

    useAnimationQueue.getState().complete('move-a');

    expect(calls.advancePhase).toBe(1);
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

  it('waits only for the player commit, never for an AI tween it overlaps', () => {
    const { calls, interactiveSession, session } = buildInteractiveSession();
    useGameplayStore.setState({ interactiveSession, session });
    useAnimationQueue.getState().enqueue({
      id: 'ai-move',
      mapId: 'map-1',
      unitId: 'ai-1',
      kind: 'movement',
      path: [
        { q: 1, r: 0 },
        { q: 2, r: 0 },
      ],
      holdsPhaseAdvance: false,
    });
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
    // The overlapping AI tween gave way; the commit runs now, not after it.
    expect(useAnimationQueue.getState().active.map((item) => item.id)).toEqual([
      'move-a',
    ]);

    useGameplayStore.getState().advanceInteractivePhase();
    expect(calls.advancePhase).toBe(0);

    useAnimationQueue.getState().complete('move-a');
    expect(calls.advancePhase).toBe(1);
  });

  it('a real movement commit holds the advance and pre-empts an AI tween on its path', () => {
    const built = buildInteractiveSession();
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
