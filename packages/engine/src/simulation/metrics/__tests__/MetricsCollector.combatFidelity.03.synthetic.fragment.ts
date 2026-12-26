import { describe, expect, it } from '@jest/globals';

import {
  GameEventType,
  MetricsCollector,
  makeEvent,
  makeResult,
} from './MetricsCollector.combatFidelity.test-helpers';

describe('MetricsCollector — combat-fidelity hydration (Phase 5)', () => {
  describe('side derivation', () => {
    it('non-canonical unit ids do not contribute to either side', () => {
      // Legacy fixtures with 'unit-A-1' / 'unit-B-1' style ids should
      // produce zero roster counts — those flows go through the
      // schemaVersion-2 swarm path that doesn't use MetricsCollector.
      const events = [
        makeEvent(GameEventType.DamageApplied, {
          unitId: 'unit-B-1',
          location: 'CT',
          damage: 10,
          armorRemaining: 5,
          structureRemaining: 10,
          locationDestroyed: false,
          sourceUnitId: 'unit-A-1',
        }),
      ];
      const collector = new MetricsCollector();
      collector.recordGame(makeResult(events));
      const m = collector.getMetrics()[0]!;
      expect(m.playerUnitsStart).toBe(0);
      expect(m.opponentUnitsStart).toBe(0);
      expect(m.totalDamageDealt.player).toBe(0);
      expect(m.totalDamageDealt.opponent).toBe(0);
    });
  });
});
