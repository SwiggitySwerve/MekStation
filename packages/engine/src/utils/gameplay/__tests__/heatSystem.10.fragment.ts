import { resolveHeatPhase } from '../gameSession';
import {
  setupGameAtHeatPhase,
  setUnitHeat,
  setComponentDamage,
} from './heatSystem.test-helpers';

describe('resolveHeatPhase', () => {
  describe('heat sink critical hit reduction (Task 7.10)', () => {
    it('does not let dissipation go negative', () => {
      let session = setupGameAtHeatPhase();
      session = setUnitHeat(session, 'unit-2', 20);
      session = setComponentDamage(session, 'unit-2', {
        heatSinksDestroyed: 15,
      });

      session = resolveHeatPhase(session);

      // 10 HS - 15 destroyed = 0 dissipation. Heat stays 20.
      expect(session.currentState.units['unit-2'].heat).toBe(20);
    });
  });
});
