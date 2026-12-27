/**
 * P2P host intent translation queues the running-with-damage PSR the way the
 * interactive session path does.
 */
import { describe, expect, it } from '@jest/globals';

import {
  HIP_AND_GYRO,
  withDamage,
  makeGrid,
  psrTuples,
} from '@/engine/__tests__/interactiveRunningDamagePsr.test-helpers';
import {
  buildDeclareMovementIntent,
  translateIntentToEvents,
} from '@/lib/p2p/intentTranslation';
import {
  GameEventType,
  GamePhase,
  MovementType,
  PSRTrigger,
} from '@/types/gameplay';
import { appendEvent, isOwnedGameSession } from '@/utils/gameplay/gameSession';

import {
  GUEST,
  openP2pMovement,
} from './intentTranslation.psrWiring.test-helpers';

describe('running-with-damage PSRs on the AI, engine and P2P paths', () => {
  it('R-7 P2P host translation emits the same declare, PSR, lock events as the session path', () => {
    let session = openP2pMovement();
    session = withDamage(session, 'guest-0', HIP_AND_GYRO);
    expect(isOwnedGameSession(session)).toBe(true);
    expect(session.currentState.phase).toBe(GamePhase.Movement);
    const guest = session.currentState.units['guest-0'];
    const to = { q: guest.position.q, r: guest.position.r + 1 };

    const result = translateIntentToEvents(
      buildDeclareMovementIntent(GUEST, {
        unitId: 'guest-0',
        from: guest.position,
        to,
        facing: guest.facing,
        movementType: MovementType.Run,
        mpUsed: 1,
        heatGenerated: 0,
      }),
      session,
      {
        grid: makeGrid(),
        movementByUnit: new Map([
          ['guest-0', { walkMP: 4, runMP: 6, jumpMP: 0 }],
        ]),
        weaponsByUnit: new Map(),
      },
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.events.map((event) => event.type)).toEqual([
      GameEventType.MovementDeclared,
      GameEventType.PSRTriggered,
      GameEventType.MovementLocked,
    ]);
    expect(result.events.map((event) => event.sequence)).toEqual([
      session.events.length,
      session.events.length + 1,
      session.events.length + 2,
    ]);
    expect(psrTuples(result.events)).toEqual([
      [PSRTrigger.RunningDamagedGyro, 0, 'movement-step:0'],
    ]);

    const applied = result.events.reduce(
      (next, event) => appendEvent(next, event),
      session,
    );
    expect(applied.currentState.units['guest-0'].pendingPSRs).toHaveLength(1);
  });
});
