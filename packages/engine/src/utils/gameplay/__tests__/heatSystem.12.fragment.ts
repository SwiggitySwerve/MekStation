import {
  GameEventType,
  GamePhase,
  type IShutdownCheckPayload,
  type IPilotHitPayload,
} from '@/types/gameplay';

import { resolveHeatPhase } from '../gameSession';
import {
  createDiceRoller,
  setupGameAtHeatPhase,
  setUnitHeat,
  setComponentDamage,
} from './heatSystem.test-helpers';

describe('resolveHeatPhase', () => {
  describe('automatic shutdown at heat 30+ (Task 7.5)', () => {
    it('auto-shuts down at heat 30 with no roll', () => {
      let session = setupGameAtHeatPhase();
      // unit-2 has 10 HS. Set to 40 -> 40-10 = 30 (auto shutdown)
      session = setUnitHeat(session, 'unit-2', 40);

      session = resolveHeatPhase(session);

      const shutdownEvents = session.events.filter(
        (e) => e.type === GameEventType.ShutdownCheck && e.actorId === 'unit-2',
      );
      expect(shutdownEvents).toHaveLength(1);
      const payload = shutdownEvents[0].payload as IShutdownCheckPayload;
      expect(payload.targetNumber).toBe(Infinity);
      expect(payload.shutdownOccurred).toBe(true);
      expect(session.currentState.units['unit-2'].shutdown).toBe(true);
    });
  });

  describe('pilot heat damage (Task 7.8/7.11)', () => {
    it('does not deal pilot damage with functional life support', () => {
      let session = setupGameAtHeatPhase();
      session = setUnitHeat(session, 'unit-2', 35); // After 10 HS: 25

      session = resolveHeatPhase(session, createDiceRoller(12));

      const pilotEvents = session.events.filter(
        (e) =>
          e.type === GameEventType.PilotHit &&
          e.actorId === 'unit-2' &&
          e.phase === GamePhase.Heat,
      );
      expect(pilotEvents).toHaveLength(0);
    });

    it.each([
      {
        name: 'deals 1 point pilot damage at heat 15-24 with damaged life support',
        startHeat: 25, // After 10 HS: 15
        wounds: 1,
      },
      {
        name: 'deals 2 points pilot damage at heat 25+ with damaged life support',
        startHeat: 35, // After 10 HS: 25
        wounds: 2,
      },
    ])('$name', ({ startHeat, wounds }) => {
      let session = setupGameAtHeatPhase();
      session = setUnitHeat(session, 'unit-2', startHeat);
      session = setComponentDamage(session, 'unit-2', { lifeSupport: 1 });

      session = resolveHeatPhase(session, createDiceRoller(12));

      const pilotEvents = session.events.filter(
        (e) =>
          e.type === GameEventType.PilotHit &&
          e.actorId === 'unit-2' &&
          e.phase === GamePhase.Heat,
      );
      expect(pilotEvents).toHaveLength(1);
      expect((pilotEvents[0].payload as IPilotHitPayload).wounds).toBe(wounds);
    });
  });
});
