import {
  GameEventType,
  type IShutdownCheckPayload,
  type IPSRTriggeredPayload,
  PSRTrigger,
} from '@/types/gameplay';

import { resolveHeatPhase } from '../gameSession';
import {
  createDiceRoller,
  setupGameAtHeatPhase,
  setUnitHeat,
} from './heatSystem.test-helpers';

describe('resolveHeatPhase', () => {
  describe('shutdown checks (Task 7.4)', () => {
    it('does not trigger shutdown check below heat 14', () => {
      let session = setupGameAtHeatPhase();
      session = setUnitHeat(session, 'unit-2', 23); // After 10 HS dissipation = 13

      session = resolveHeatPhase(session);

      const shutdownEvents = session.events.filter(
        (e) => e.type === GameEventType.ShutdownCheck && e.actorId === 'unit-2',
      );
      expect(shutdownEvents).toHaveLength(0);
      expect(session.currentState.units['unit-2'].heat).toBe(13);
    });

    it('triggers shutdown check at heat 14+', () => {
      let session = setupGameAtHeatPhase();
      // unit-2 has 10 HS. Set to 25 -> 25-10=15, TN=4
      session = setUnitHeat(session, 'unit-2', 25);

      // Roll high to avoid shutdown
      session = resolveHeatPhase(session, createDiceRoller(10));

      const shutdownEvents = session.events.filter(
        (e) => e.type === GameEventType.ShutdownCheck && e.actorId === 'unit-2',
      );
      expect(shutdownEvents).toHaveLength(1);
      const payload = shutdownEvents[0].payload as IShutdownCheckPayload;
      expect(payload.heatLevel).toBe(15);
      expect(payload.targetNumber).toBe(4);
      expect(payload.shutdownOccurred).toBe(false);
    });

    function resolveFailedShutdown() {
      let session = setupGameAtHeatPhase();
      session = setUnitHeat(session, 'unit-2', 25); // After dissipation: 15, TN=4

      // Roll 3 — fails TN 4
      return resolveHeatPhase(session, createDiceRoller(3));
    }

    it('shuts down when roll fails', () => {
      const session = resolveFailedShutdown();

      const shutdownEvents = session.events.filter(
        (e) => e.type === GameEventType.ShutdownCheck && e.actorId === 'unit-2',
      );
      expect(shutdownEvents).toHaveLength(1);
      expect(
        (shutdownEvents[0].payload as IShutdownCheckPayload).shutdownOccurred,
      ).toBe(true);
      expect(session.currentState.units['unit-2'].shutdown).toBe(true);
    });

    it('emits PSR on shutdown', () => {
      const session = resolveFailedShutdown();

      const psrEvents = session.events.filter(
        (e) => e.type === GameEventType.PSRTriggered && e.actorId === 'unit-2',
      );
      expect(psrEvents.length).toBeGreaterThanOrEqual(1);
      expect((psrEvents[0].payload as IPSRTriggeredPayload).reason).toBe(
        'Reactor shutdown',
      );
      expect((psrEvents[0].payload as IPSRTriggeredPayload).reasonCode).toBe(
        PSRTrigger.Shutdown,
      );
    });
  });
});
