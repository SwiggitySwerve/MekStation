import { GameStatus, GameSide, type IGameState } from '@/types/gameplay';
/**
 * Game State Tests
 *
 * Tests for event-sourced game state derivation.
 */

import {
  createInitialGameState,
  isGameOver,
  checkVictoryConditions,
} from '../gameState';
import { createTestConfig } from './game.test-helpers';
import { createStateWithUnits } from './gameState.test-helpers';

describe('isGameOver', () => {
  it.each([
    { title: 'true for completed', status: GameStatus.Completed, over: true },
    { title: 'true for abandoned', status: GameStatus.Abandoned, over: true },
    { title: 'false for active', status: GameStatus.Active, over: false },
  ])('should return $title games', ({ status, over }) => {
    const state: IGameState = { ...createInitialGameState('game-1'), status };

    expect(isGameOver(state)).toBe(over);
  });
});

// =============================================================================
// Victory Conditions
// =============================================================================

describe('checkVictoryConditions', () => {
  const config = createTestConfig();

  it.each([
    {
      title: 'null when game continues',
      playerDestroyed: false,
      opponentDestroyed: false,
      winner: null,
    },
    {
      title: 'opponent victory when player is eliminated',
      playerDestroyed: true,
      opponentDestroyed: false,
      winner: GameSide.Opponent,
    },
    {
      title: 'player victory when opponent is eliminated',
      playerDestroyed: false,
      opponentDestroyed: true,
      winner: GameSide.Player,
    },
    {
      title: 'draw when both sides are eliminated',
      playerDestroyed: true,
      opponentDestroyed: true,
      winner: 'draw',
    },
  ])(
    'should return $title',
    ({ playerDestroyed, opponentDestroyed, winner }) => {
      const state = createStateWithUnits([
        { id: 'p1', side: GameSide.Player, destroyed: playerDestroyed },
        { id: 'o1', side: GameSide.Opponent, destroyed: opponentDestroyed },
      ]);

      expect(checkVictoryConditions(state, config)).toBe(winner);
    },
  );

  // 2 vs 1 survivors do not decide it.
  it.each([
    {
      title: 'even with more player survivors',
      extraPlayers: [{ id: 'p2', side: GameSide.Player, destroyed: false }],
    },
    { title: 'with equal forces', extraPlayers: [] },
  ])('should return draw at turn limit $title', ({ extraPlayers }) => {
    const configWithLimit = createTestConfig({ turnLimit: 10 });
    const state = createStateWithUnits(
      [
        { id: 'p1', side: GameSide.Player, destroyed: false },
        ...extraPlayers,
        { id: 'o1', side: GameSide.Opponent, destroyed: false },
      ],
      { turn: 11 },
    );

    const result = checkVictoryConditions(state, configWithLimit);

    expect(result).toBe('draw');
  });
});
