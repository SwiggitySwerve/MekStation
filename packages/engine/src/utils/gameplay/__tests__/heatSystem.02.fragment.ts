import { GameEventType, type IHeatPayload } from '@/types/gameplay';

import { resolveHeatPhase } from '../gameSession';
import {
  setupGameAtHeatPhase,
  setUnitHeat,
  setComponentDamage,
} from './heatSystem.test-helpers';

describe('resolveHeatPhase', () => {
  describe('basic heat dissipation', () => {
    it.each([
      { name: 'dissipates heat using unit heat sinks', heat: 15 },
      { name: 'does not go below 0 heat', heat: 5 },
    ])('$name', ({ heat }) => {
      let session = setupGameAtHeatPhase();
      session = setUnitHeat(session, 'unit-1', heat);

      session = resolveHeatPhase(session);

      // unit-1 has 20 heat sinks, so the result is clamped at 0
      expect(session.currentState.units['unit-1'].heat).toBe(0);
    });
  });

  describe('engine critical hit heat generation (Task 7.9)', () => {
    it('adds +5 heat per engine hit', () => {
      let session = setupGameAtHeatPhase();
      session = setComponentDamage(session, 'unit-1', { engineHits: 1 });

      session = resolveHeatPhase(session);

      // 0 + 5 engine heat - 20 dissipation = 0 (clamped)
      // But heat generated event should show 5
      const heatGenEvents = session.events.filter(
        (e) => e.type === GameEventType.HeatGenerated && e.actorId === 'unit-1',
      );
      expect(heatGenEvents.length).toBeGreaterThanOrEqual(1);
      const lastHeatGen = heatGenEvents[heatGenEvents.length - 1];
      expect((lastHeatGen.payload as IHeatPayload).amount).toBe(5);
    });

    it('adds +10 heat for 2 engine hits', () => {
      let session = setupGameAtHeatPhase();
      session = setComponentDamage(session, 'unit-2', { engineHits: 2 });

      session = resolveHeatPhase(session);

      // unit-2 has 10 heat sinks: 0 + 10 engine heat - 10 dissipation = 0
      const heatGenEvents = session.events.filter(
        (e) => e.type === GameEventType.HeatGenerated && e.actorId === 'unit-2',
      );
      expect(heatGenEvents.length).toBeGreaterThanOrEqual(1);
      const payload = heatGenEvents[heatGenEvents.length - 1]
        .payload as IHeatPayload;
      expect(payload.amount).toBe(10);
    });
  });
});
