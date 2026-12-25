import { pilot } from '@/engine/__tests__/catalogBattle';
/** The custom objective: people say when it is met. */
import { calculateGameOutcome } from '@/lib/battle-session/GameOutcomeCalculator';
import { GameEventType, GameSide, GameStatus } from '@/types/gameplay';
import { createGameSession, startGame } from '@/utils/gameplay/gameSessionCore';
import { deriveState } from '@/utils/gameplay/gameState';
import {
  battleEndLabel,
  derivePostBattleReport,
} from '@/utils/gameplay/postBattleReport';

import { battleGoal } from '../crippleVictory';
import {
  customResultRefusal,
  declareCustomResult,
  type VictoryWinner,
} from '../customVictory';

const { Player, Opponent } = GameSide;

function opened(conditions: readonly string[] = ['custom:Hold the gate.']) {
  return startGame(
    createGameSession(
      {
        mapRadius: 8,
        turnLimit: 0,
        victoryConditions: conditions,
        optionalRules: [],
      },
      [pilot('a', Player), pilot('b', Opponent)],
    ),
    Player,
  );
}

/** `[who answers, the winner they name]`; no side is someone deciding alone. */
type Answer = readonly [GameSide | undefined, VictoryWinner | null];
const play = (answers: readonly Answer[]) =>
  answers.reduce(
    (session, [by, winner]) => declareCustomResult(session, by, winner),
    opened(),
  );

describe('custom objective', () => {
  it.each<[string, readonly Answer[], VictoryWinner]>([
    ['one person alone', [[undefined, Player]], Player],
    ['a game master who calls a draw', [[undefined, 'draw']], 'draw'],
    ['a side that names the enemy', [[Player, Opponent]], Opponent],
    [
      'a claim the other side agrees to',
      [
        [Player, Player],
        [Opponent, Player],
      ],
      Player,
    ],
    [
      'an agreed draw',
      [
        [Opponent, 'draw'],
        [Player, 'draw'],
      ],
      'draw',
    ],
  ])('ends the battle for %s', (_case, answers, winner) => {
    const session = play(answers);
    expect(session.currentState.status).toBe(GameStatus.Completed);
    expect(session.currentState.result).toMatchObject({
      winner,
      reason: 'objective',
    });
    expect(deriveState(session.id, session.events)).toEqual(
      session.currentState,
    );
  });

  it.each<[string, readonly Answer[], Answer | undefined]>([
    ['a claim of its own', [[Player, Player]], [Player, Player]],
    ['a proposed draw', [[Player, 'draw']], undefined],
    [
      'a refused claim',
      [
        [Player, Player],
        [Opponent, null],
      ],
      undefined,
    ],
  ])('waits after %s', (_case, answers, open) => {
    const session = play(answers);
    expect(session.currentState.status).toBe(GameStatus.Active);
    expect(session.events.at(-1)?.type).toBe(
      GameEventType.VictoryProposalChanged,
    );
    const [by, winner] = answers.at(-1)!;
    expect(session.currentState.victoryProposal).toEqual(
      winner === null ? undefined : { by, winner },
    );
    if (open)
      expect(
        customResultRefusal(session.currentState, open[0], open[1]),
      ).toBeDefined();
    expect(deriveState(session.id, session.events)).toEqual(
      session.currentState,
    );
  });

  it.each<[string, readonly Answer[], Answer]>([
    ['nothing to refuse', [], [Opponent, null]],
    ['nobody alone to refuse', [[Player, Player]], [undefined, null]],
    ['another result first', [[Player, Player]], [Opponent, 'draw']],
  ])('refuses %s', (_case, before, [by, winner]) => {
    expect(() => declareCustomResult(play(before), by, winner)).toThrow();
  });

  it('refuses a battle that does not record the objective', () => {
    expect(() =>
      declareCustomResult(opened(['destroy_all']), undefined, Player),
    ).toThrow();
  });

  it('shows the recorded description as the goal', () => {
    const goal = battleGoal(opened().currentState, 0);
    expect(goal.label).toBe('Custom Objective');
    expect(goal.detail).toContain('Hold the gate.');
  });

  it.each<[VictoryWinner, 'victory' | 'defeat' | 'draw', string]>([
    [Player, 'victory', 'Custom Objective Met'],
    [Opponent, 'defeat', 'Custom Objective Not Met'],
    ['draw', 'draw', 'Declared a Draw'],
  ])('reports a result for %s', (winner, result, label) => {
    const session = play([[undefined, winner]]);
    expect(battleEndLabel(derivePostBattleReport(session), result)).toBe(label);
    const outcome = calculateGameOutcome({
      state: session.currentState,
      events: session.events,
      config: session.config,
      startedAt: session.createdAt,
      endedAt: session.updatedAt,
    });
    expect(outcome.description).toMatch(
      winner === Player
        ? /custom objective was met/
        : winner === 'draw'
          ? /declared a draw/
          : /custom objective was not met/,
    );
  });
});
