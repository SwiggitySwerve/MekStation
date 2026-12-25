import {
  createTurnEndedEvent,
  createDamageEvent,
  type IGameEvent,
  type LongGameDetectorTestContext,
} from './LongGameDetector.test-helpers';

export function runLongGameIntegrationTests({
  getDetector,
}: LongGameDetectorTestContext): void {
  describe('threshold variations', () => {
    it('respects custom threshold of 200', () => {
      const events: IGameEvent[] = [
        createTurnEndedEvent('game-1', 1),
        createTurnEndedEvent('game-1', 150),
      ];

      const anomalies = getDetector().detect(events, 200);

      expect(anomalies).toHaveLength(0);
    });
  });

  // =========================================================================
  // Integration Tests
  // =========================================================================

  describe('integration scenarios', () => {
    it('handles realistic battle with mixed events', () => {
      const events: IGameEvent[] = [
        createTurnEndedEvent('game-1', 1),
        createDamageEvent('game-1', 5),
        createTurnEndedEvent('game-1', 10),
        createDamageEvent('game-1', 25),
        createTurnEndedEvent('game-1', 50),
        createTurnEndedEvent('game-1', 51),
      ];

      const anomalies = getDetector().detect(events, 50);

      expect(anomalies).toHaveLength(1);
      expect(anomalies[0].actualValue).toBe(51);
    });
  });
}
