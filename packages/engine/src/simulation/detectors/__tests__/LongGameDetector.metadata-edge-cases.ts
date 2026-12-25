import {
  createTurnEndedEvent,
  createDamageEvent,
  type IGameEvent,
  type LongGameDetectorTestContext,
} from './LongGameDetector.test-helpers';

export function runLongGameMetadataEdgeTests({
  getDetector,
}: LongGameDetectorTestContext): void {
  describe('event type handling', () => {
    it('detects long game from any event type', () => {
      const events: IGameEvent[] = [
        createTurnEndedEvent('game-1', 1),
        createDamageEvent('game-1', 51),
      ];

      const anomalies = getDetector().detect(events, 50);

      expect(anomalies).toHaveLength(1);
    });
  });

  // =========================================================================
  // Anomaly Metadata Tests
  // =========================================================================

  describe('anomaly metadata', () => {
    it('generates unique anomaly IDs', () => {
      const events: IGameEvent[] = [
        createTurnEndedEvent('game-1', 1),
        createTurnEndedEvent('game-1', 51),
        createTurnEndedEvent('game-2', 1),
        createTurnEndedEvent('game-2', 51),
      ];

      const anomalies = getDetector().detect(events, 50);

      expect(anomalies[0].id).not.toBe(anomalies[1].id);
      expect(anomalies[0].id).toContain('anom-long-game');
    });

    it('includes timestamp in anomaly', () => {
      const events: IGameEvent[] = [
        createTurnEndedEvent('game-1', 1),
        createTurnEndedEvent('game-1', 51),
      ];

      const anomalies = getDetector().detect(events, 50);

      expect(anomalies[0].timestamp).toBeGreaterThan(0);
      expect(typeof anomalies[0].timestamp).toBe('number');
    });
  });

  // =========================================================================
  // Edge Cases and Boundary Conditions
  // =========================================================================

  describe('edge cases and boundary conditions', () => {
    it('handles turns in reverse order', () => {
      const events: IGameEvent[] = [
        createTurnEndedEvent('game-1', 100),
        createTurnEndedEvent('game-1', 75),
        createTurnEndedEvent('game-1', 51),
      ];

      const anomalies = getDetector().detect(events, 50);

      expect(anomalies).toHaveLength(1);
      expect(anomalies[0].actualValue).toBe(100);
    });
  });

  // =========================================================================
  // Threshold Variation Tests
  // =========================================================================
}
