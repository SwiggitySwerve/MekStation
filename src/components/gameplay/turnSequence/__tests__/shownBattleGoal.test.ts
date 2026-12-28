/**
 * What decides the battle and how it stands, as each reader sees it. The turn
 * order panel and the watched battle show these words.
 */
import type { IGameState } from '@/types/gameplay';

import { GameSide } from '@/types/gameplay';

import { shownBattleGoal } from '../shownBattleGoal';

const base = {
  units: {},
  mission: { kind: 'base', attacker: 'player', crippledAtStart: [] },
  objectives: {
    '0,0': { controlSide: 'player', holdProgress: 1, holdTurnsRequired: 2 },
  },
} as unknown as IGameState;

describe('shownBattleGoal', () => {
  it.each([
    [GameSide.Player, 'Take the Base', 'You Hold It 1/2'],
    [GameSide.Opponent, 'Hold the Base', 'Enemy Holds It 1/2'],
    [null, 'Base', 'Attackers Hold It 1/2'],
  ] as const)('gives a %s reader the goal and standing', (side, goal, now) => {
    expect(shownBattleGoal(base, 0, side)).toMatchObject({
      label: goal,
      standing: now,
    });
  });

  it('names the turn before the side of reinforcements still to come', () => {
    const waiting = {
      units: {},
      reinforcements: { late: { turn: 4, unit: { side: 'opponent' } } },
    } as unknown as IGameState;
    expect(shownBattleGoal(waiting, 0, GameSide.Player).standing).toBe(
      'Turn 4: Enemy Reinforcements',
    );
  });
});
