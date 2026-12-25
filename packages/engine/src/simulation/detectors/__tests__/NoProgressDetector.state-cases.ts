import {
  GameSide,
  createBattleState,
  createDestroyedEvent,
  createHeatEvent,
  createTurnEndedEvent,
  type NoProgressDetectorTestContext,
  type IGameEvent,
} from './NoProgressDetector.test-helpers';

export function runNoProgressStateTests({
  getDetector,
}: NoProgressDetectorTestContext): void {
  describe('heat detection', () => {
    it('resets counter on heat generation', () => {
      const battleState = createBattleState([
        { id: 'unit-1', name: 'Atlas', side: GameSide.Player },
      ]);

      const events: IGameEvent[] = [
        createTurnEndedEvent('game-1', 1),
        createTurnEndedEvent('game-1', 2),
        createTurnEndedEvent('game-1', 3),
        createHeatEvent('game-1', 4, 'unit-1', 15, 4),
        createTurnEndedEvent('game-1', 4),
        createTurnEndedEvent('game-1', 5),
      ];

      const anomalies = getDetector().detect(events, battleState, 5);

      expect(anomalies).toHaveLength(0);
    });
  });

  describe('destroyed unit handling', () => {
    it('destroyed units do not prevent no-progress detection', () => {
      const battleState = createBattleState([
        { id: 'unit-1', name: 'Atlas', side: GameSide.Player },
        { id: 'unit-2', name: 'Locust', side: GameSide.Opponent },
      ]);

      const events: IGameEvent[] = [
        createDestroyedEvent('game-1', 1, 'unit-2', 1),
        createTurnEndedEvent('game-1', 1),
        createTurnEndedEvent('game-1', 2),
        createTurnEndedEvent('game-1', 3),
        createTurnEndedEvent('game-1', 4),
        createTurnEndedEvent('game-1', 5),
      ];

      const anomalies = getDetector().detect(events, battleState, 5);

      expect(anomalies).toHaveLength(1);
    });
  });
}
