/**
 * P2P host intent translation queues the terrain PSR once, between the
 * movement declaration and its lock.
 */
import { describe, expect, it } from '@jest/globals';

import {
  WATER_1,
  makeGrid,
  psrTuples,
} from '@/engine/__tests__/interactiveTerrainPsr.test-helpers';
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
import { diceRollerFromD6 } from '@/utils/gameplay/diceTypes';
import { appendEvent, isOwnedGameSession } from '@/utils/gameplay/gameSession';

import {
  GUEST,
  openP2pMovement,
} from './intentTranslation.psrWiring.test-helpers';

describe('interactive terrain PSRs on the AI, engine and P2P paths', () => {
  it('T-I7 P2P host translation emits declare, PSR, lock with dense sequences, rolled once', () => {
    const session = openP2pMovement();
    expect(isOwnedGameSession(session)).toBe(true);
    expect(session.currentState.phase).toBe(GamePhase.Movement);
    const guest = session.currentState.units['guest-0'];
    const to = { q: guest.position.q, r: guest.position.r + 1 };
    const grid = makeGrid({ [`${to.q},${to.r}`]: WATER_1 });

    const result = translateIntentToEvents(
      buildDeclareMovementIntent(GUEST, {
        unitId: 'guest-0',
        from: guest.position,
        to,
        facing: guest.facing,
        movementType: MovementType.Walk,
        mpUsed: 1,
        heatGenerated: 0,
      }),
      session,
      {
        grid,
        movementByUnit: new Map([
          ['guest-0', { walkMP: 4, runMP: 6, jumpMP: 0 }],
        ]),
        weaponsByUnit: new Map(),
        // The water is rolled on the way, with the host's dice: a pass.
        diceRoller: diceRollerFromD6(() => 6),
      },
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.events.map((event) => event.type)).toEqual([
      GameEventType.MovementDeclared,
      GameEventType.PSRTriggered,
      GameEventType.PSRResolved,
      GameEventType.MovementLocked,
    ]);
    expect(result.events.map((event) => event.sequence)).toEqual([
      session.events.length,
      session.events.length + 1,
      session.events.length + 2,
      session.events.length + 3,
    ]);
    expect(psrTuples(result.events)).toEqual([
      [PSRTrigger.EnteringWater, -1, 'movement-step:0'],
    ]);

    const applied = result.events.reduce(
      (next, event) => appendEvent(next, event),
      session,
    );
    expect(applied.currentState.units['guest-0'].pendingPSRs).toEqual([]);
  });
});
