import { GameEventType, type IShutdownCheckPayload } from '@/types/gameplay';

import { resolveHeatPhase } from '../gameSession';
import {
  createDiceRoller,
  setupGameAtHeatPhase,
  setUnitHeat,
} from './heatSystem.test-helpers';

describe('Smoke: ShutdownCheck TN & Replay Fidelity (Tasks 14.5 / 14.6)', () => {
  it('14 heat after cooling → ShutdownCheck with TN 4', () => {
    // Task 14.5: heat 14 left after dissipation must trigger a shutdown
    // check with the canonical threshold TN.
    //
    // unit-2 has 10 HS, so set 24: 24 - 10 = 14 → TN = 4.
    let session = setupGameAtHeatPhase();
    session = setUnitHeat(session, 'unit-2', 24);

    session = resolveHeatPhase(session, createDiceRoller(6));

    const shutdownEvents = session.events.filter(
      (e) => e.type === GameEventType.ShutdownCheck && e.actorId === 'unit-2',
    );
    expect(shutdownEvents).toHaveLength(1);
    const payload = shutdownEvents[0].payload as IShutdownCheckPayload;
    expect(payload.heatLevel).toBe(14);
    expect(payload.targetNumber).toBe(4);
    expect(payload.roll).toBe(6);
    expect(payload.shutdownOccurred).toBe(false);
  });

  it('replay fidelity: same seeded dice sequence produces identical shutdown outcome', () => {
    // Task 14.6: deterministic roller → identical shutdown roll outcome
    // when the same session is resolved twice under the same roller.
    const buildSession = () => {
      let session = setupGameAtHeatPhase();
      session = setUnitHeat(session, 'unit-2', 24);
      return session;
    };

    // Same fixed roll (total 3 → shutdown on TN 4)
    const sessionA = resolveHeatPhase(buildSession(), createDiceRoller(3));
    const sessionB = resolveHeatPhase(buildSession(), createDiceRoller(3));

    const shutdownsA = sessionA.events.filter(
      (e) => e.type === GameEventType.ShutdownCheck && e.actorId === 'unit-2',
    );
    const shutdownsB = sessionB.events.filter(
      (e) => e.type === GameEventType.ShutdownCheck && e.actorId === 'unit-2',
    );

    expect(shutdownsA).toHaveLength(1);
    expect(shutdownsB).toHaveLength(1);

    const payloadA = shutdownsA[0].payload as IShutdownCheckPayload;
    const payloadB = shutdownsB[0].payload as IShutdownCheckPayload;

    expect(payloadA.roll).toBe(payloadB.roll);
    expect(payloadA.targetNumber).toBe(payloadB.targetNumber);
    expect(payloadA.heatLevel).toBe(payloadB.heatLevel);
    expect(payloadA.shutdownOccurred).toBe(payloadB.shutdownOccurred);
    expect(payloadA.shutdownOccurred).toBe(true);

    // Final unit state also identical
    expect(sessionA.currentState.units['unit-2'].heat).toBe(
      sessionB.currentState.units['unit-2'].heat,
    );
    expect(sessionA.currentState.units['unit-2'].shutdown).toBe(
      sessionB.currentState.units['unit-2'].shutdown,
    );
  });
});
