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
  it('gives the ordinary elimination deadline once without changing scored goals', () => {
    const elimination = { units: {} } as IGameState;
    expect(shownBattleGoal(elimination, 4, null).summary).toBe(
      'Last side standing or draw at timeout.',
    );
    expect(
      shownBattleGoal(
        { ...elimination, pointsAtOpening: {} } as IGameState,
        4,
        null,
      ).summary,
    ).toBeUndefined();
    expect(shownBattleGoal(base, 4, GameSide.Player).summary).toBeUndefined();
  });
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

  it('counts the rounds in the deadline and the base hold separately', () => {
    expect(shownBattleGoal(base, 4, GameSide.Player)).toMatchObject({
      label: 'Take the Base · 4\u00a0Rounds',
      detail: expect.stringMatching(/2 rounds in a row.*After round 4 /),
      standing: 'You Hold It 1/2',
    });
  });

  it('counts a one-round hold without a battle deadline', () => {
    const single = {
      ...base,
      objectives: { '0,0': { holdTurnsRequired: 1 } },
    } as unknown as IGameState;
    expect(shownBattleGoal(single, 0, null).detail).toContain(
      'hold the base for 1 round,',
    );
  });

  it('keeps the scenario author’s words when the limit is one round', () => {
    const custom = {
      units: {},
      customVictory: { description: 'After turn 1 take the next turn.' },
    } as unknown as IGameState;
    expect(shownBattleGoal(custom, 1, null)).toMatchObject({
      label: 'Custom Objective · 1\u00a0Round',
      detail: expect.stringMatching(
        /^After turn 1 take the next turn\..*After round 1 /,
      ),
    });
  });

  it('names the round before the side of reinforcements still to come', () => {
    const waiting = {
      units: {},
      reinforcements: { late: { turn: 4, unit: { side: 'opponent' } } },
    } as unknown as IGameState;
    expect(shownBattleGoal(waiting, 0, GameSide.Player).standing).toBe(
      'Round 4: Enemy Reinforcements',
    );
  });

  it('says nothing of the spares that wait to be called', () => {
    const spare = { turn: 100000, unit: { side: 'opponent' } };
    const waiting = {
      units: {},
      reinforcements: { 'late-spare-1': spare },
    } as unknown as IGameState;
    expect(
      shownBattleGoal(waiting, 0, GameSide.Player).standing,
    ).toBeUndefined();
  });
});
