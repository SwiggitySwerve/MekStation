import {
  GameSide,
  createBattleState,
  createMovementEvent,
  createTurnEndedEvent,
  type PassiveUnitDetectorTestContext,
  type IGameEvent,
} from './PassiveUnitDetector.test-helpers';

export function runPassiveUnitMetadataTests({
  getDetector,
}: PassiveUnitDetectorTestContext): void {
  describe('anomaly structure and metadata', () => {
    it('fills type, values, unit, message, turn, battle and timestamp', () => {
      const battleState = createBattleState([
        { id: 'unit-1', name: 'Atlas AS7-D', side: GameSide.Player },
      ]);

      const events: IGameEvent[] = [1, 2, 3, 4, 5].map((turn) =>
        createTurnEndedEvent('battle-123', turn),
      );

      const anomalies = getDetector().detect(events, battleState, 5);

      expect(anomalies[0]).toMatchObject({
        type: 'passive-unit',
        severity: 'warning',
        thresholdUsed: 5,
        actualValue: 5,
        configKey: 'passiveUnitThreshold',
        unitId: 'unit-1',
        turn: 5,
        battleId: 'battle-123',
      });
      expect(anomalies[0].message).toContain('Atlas AS7-D');
      expect(anomalies[0].message).toContain('5');
      expect(anomalies[0].timestamp).toBeGreaterThan(0);
    });
  });

  describe('multiple units', () => {
    it('detects inactivity for multiple units', () => {
      const battleState = createBattleState([
        { id: 'unit-1', name: 'Atlas', side: GameSide.Player },
        { id: 'unit-2', name: 'Jagermech', side: GameSide.Player },
      ]);

      const events: IGameEvent[] = [
        createTurnEndedEvent('game-1', 1),
        createTurnEndedEvent('game-1', 2),
        createTurnEndedEvent('game-1', 3),
        createTurnEndedEvent('game-1', 4),
        createTurnEndedEvent('game-1', 5),
      ];

      const anomalies = getDetector().detect(events, battleState, 5);

      expect(anomalies).toHaveLength(2);
      expect(anomalies[0].unitId).toBe('unit-1');
      expect(anomalies[1].unitId).toBe('unit-2');
    });

    it('detects selective inactivity', () => {
      const battleState = createBattleState([
        { id: 'unit-1', name: 'Atlas', side: GameSide.Player },
        { id: 'unit-2', name: 'Jagermech', side: GameSide.Player },
      ]);

      const events: IGameEvent[] = [
        createMovementEvent('game-1', 1, 'unit-1', 1),
        createTurnEndedEvent('game-1', 1, 2),
        createTurnEndedEvent('game-1', 2, 3),
        createTurnEndedEvent('game-1', 3, 4),
        createTurnEndedEvent('game-1', 4, 5),
        createTurnEndedEvent('game-1', 5, 6),
      ];

      const anomalies = getDetector().detect(events, battleState, 5);

      expect(anomalies).toHaveLength(1);
      expect(anomalies[0].unitId).toBe('unit-2');
    });
  });
}
