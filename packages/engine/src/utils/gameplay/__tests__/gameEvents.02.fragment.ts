/**
 * Game Events Tests
 *
 * Comprehensive tests for game event factory functions and serialization utilities.
 */

import {
  GameEventType,
  GamePhase,
  GameSide,
  type IInitiativeRolledPayload,
} from '@/types/gameplay';

import {
  createInitiativeOrderSetEvent,
  createInitiativeRolledEvent,
} from '../gameEvents';

describe('Initiative Event Factories', () => {
  describe('createInitiativeRolledEvent', () => {
    it('should create a valid initiative rolled event', () => {
      const event = createInitiativeRolledEvent(
        'game-1',
        3,
        1,
        8,
        5,
        GameSide.Player,
        GameSide.Opponent,
      );

      expect(event.type).toBe(GameEventType.InitiativeRolled);
      expect(event.gameId).toBe('game-1');
      expect(event.sequence).toBe(3);
      expect(event.turn).toBe(1);
      expect(event.phase).toBe(GamePhase.Initiative);
    });

    it('should include all roll data in payload', () => {
      const event = createInitiativeRolledEvent(
        'game-1',
        3,
        2,
        10,
        7,
        GameSide.Player,
        GameSide.Player,
      );
      const payload = event.payload as IInitiativeRolledPayload;

      expect(payload.playerRoll).toBe(10);
      expect(payload.opponentRoll).toBe(7);
      expect(payload.winner).toBe(GameSide.Player);
      expect(payload.movesFirst).toBe(GameSide.Player);
    });

    it('should handle opponent winning initiative', () => {
      const event = createInitiativeRolledEvent(
        'game-1',
        3,
        1,
        5,
        9,
        GameSide.Opponent,
        GameSide.Player,
      );
      const payload = event.payload as IInitiativeRolledPayload;

      expect(payload.winner).toBe(GameSide.Opponent);
      expect(payload.movesFirst).toBe(GameSide.Player);
    });

    it.each([
      [2, 12, GameSide.Opponent, GameSide.Player],
      [12, 2, GameSide.Player, GameSide.Opponent],
    ])(
      'should handle edge case dice rolls (%i against %i)',
      (playerRoll, opponentRoll, winner, movesFirst) => {
        const event = createInitiativeRolledEvent(
          'game-1',
          1,
          1,
          playerRoll,
          opponentRoll,
          winner,
          movesFirst,
        );
        const payload = event.payload as IInitiativeRolledPayload;
        expect(payload.playerRoll).toBe(playerRoll);
        expect(payload.opponentRoll).toBe(opponentRoll);
      },
    );
  });

  describe('createInitiativeOrderSetEvent', () => {
    it('should create a replayable initiative order event', () => {
      const event = createInitiativeOrderSetEvent(
        'game-1',
        4,
        2,
        GameSide.Player,
        GameSide.Opponent,
      );

      expect(event.type).toBe(GameEventType.InitiativeOrderSet);
      expect(event.gameId).toBe('game-1');
      expect(event.sequence).toBe(4);
      expect(event.turn).toBe(2);
      expect(event.phase).toBe(GamePhase.Initiative);
      expect(event.payload).toMatchObject({
        winner: GameSide.Player,
        firstMover: GameSide.Opponent,
        secondMover: GameSide.Player,
      });
    });
  });
});
