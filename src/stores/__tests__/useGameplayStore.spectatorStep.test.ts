import { catalogBattle } from '@/engine/__tests__/catalogBattle';
import { useGameplayStore } from '@/stores/useGameplayStore';
import { GamePhase, GameSide } from '@/types/gameplay/GameSessionInterfaces';

interface FakeSessionOptions {
  readonly startPhase: GamePhase;
  readonly gameOverAt?: GamePhase;
  readonly startsGameOver?: boolean;
}

const NEXT_PHASE: Partial<Record<GamePhase, GamePhase>> = {
  [GamePhase.PhysicalAttack]: GamePhase.Heat,
  [GamePhase.Heat]: GamePhase.End,
  [GamePhase.End]: GamePhase.Initiative,
};

function fakeSession({
  startPhase,
  gameOverAt,
  startsGameOver = false,
}: FakeSessionOptions) {
  let phase = startPhase;
  let gameOver = startsGameOver;
  const runAITurn = jest.fn();
  const advancePhase = jest.fn(() => {
    phase = NEXT_PHASE[phase] ?? phase;
    if (phase === gameOverAt) gameOver = true;
  });
  const session = {
    isGameOver: () => gameOver,
    getState: () => ({ phase }),
    getSession: () => ({
      id: 'spectator-session',
      currentState: { phase },
    }),
    runAITurn,
    advancePhase,
  };
  return { session, runAITurn, advancePhase };
}

function installSession(session: unknown): void {
  useGameplayStore.setState({
    interactiveSession: session as never,
    session: null,
  });
}

beforeEach(() => {
  useGameplayStore.getState().reset();
});

describe('stepSpectatorTurn', () => {
  it('runs both sides and advances when the engine is in PhysicalAttack', () => {
    const { session, runAITurn, advancePhase } = fakeSession({
      startPhase: GamePhase.PhysicalAttack,
    });
    installSession(session);

    const step = useGameplayStore.getState().stepSpectatorTurn();

    expect(step).toEqual({ continued: true });
    expect(runAITurn).toHaveBeenNthCalledWith(1, GameSide.Player);
    expect(runAITurn).toHaveBeenNthCalledWith(2, GameSide.Opponent);
    expect(advancePhase).toHaveBeenCalledTimes(3);
    expect(useGameplayStore.getState().session?.currentState.phase).toBe(
      GamePhase.Initiative,
    );
  });

  it('shows the last turn when the battle ends in it', () => {
    const { session } = fakeSession({
      startPhase: GamePhase.PhysicalAttack,
      gameOverAt: GamePhase.Heat,
    });
    installSession(session);

    const step = useGameplayStore.getState().stepSpectatorTurn();

    expect(step).toEqual({ continued: false });
    expect(useGameplayStore.getState().session?.currentState.phase).toBe(
      GamePhase.Initiative,
    );
  });

  it('leaves a watched battle and the screen agreeing at the end', () => {
    const { session } = catalogBattle(
      'battlemechs/2-star-league/standard/Atlas AS7-D',
      5,
    );
    installSession(session);

    let turns = 0;
    while (useGameplayStore.getState().stepSpectatorTurn().continued) {
      expect(++turns).toBeLessThan(60);
    }

    expect(session.isGameOver()).toBe(true);
    expect(useGameplayStore.getState().session?.events).toHaveLength(
      session.getSession().events.length,
    );
  });

  it('does nothing when the game is already over', () => {
    const { session, runAITurn, advancePhase } = fakeSession({
      startPhase: GamePhase.Movement,
      startsGameOver: true,
    });
    installSession(session);

    const step = useGameplayStore.getState().stepSpectatorTurn();

    expect(step).toEqual({ continued: false });
    expect(runAITurn).not.toHaveBeenCalled();
    expect(advancePhase).not.toHaveBeenCalled();
    expect(useGameplayStore.getState().session).toBeNull();
  });

  it('reports no continuation without a live session', () => {
    expect(useGameplayStore.getState().stepSpectatorTurn()).toEqual({
      continued: false,
    });
  });
});
