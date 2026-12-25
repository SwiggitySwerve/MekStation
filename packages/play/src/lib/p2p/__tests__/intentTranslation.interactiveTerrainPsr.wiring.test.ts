/**
 * P2P host intent translation queues the terrain PSR once, between the
 * movement declaration and its lock.
 */
import { describe, expect, it } from '@jest/globals';

import {
  WATER_1,
  makeGrid,
  makeUnit,
  psrTuples,
} from '@/engine/__tests__/interactiveTerrainPsr.test-helpers';
import {
  buildDeclareMovementIntent,
  translateIntentToEvents,
} from '@/lib/p2p/intentTranslation';
import {
  GameEventType,
  GamePhase,
  GameSide,
  MovementType,
  PSRTrigger,
} from '@/types/gameplay';
import { diceRollerFromD6 } from '@/utils/gameplay/diceTypes';
import {
  advancePhase,
  appendEvent,
  createGameSession,
  isOwnedGameSession,
  rollInitiative,
  startGame,
} from '@/utils/gameplay/gameSession';

describe('interactive terrain PSRs on the AI, engine and P2P paths', () => {
  it('T-I7 P2P host translation emits declare, PSR, lock with dense sequences, rolled once', () => {
    const HOST = 'host-peer';
    const GUEST = 'guest-peer';
    let session = createGameSession(
      {
        mapRadius: 8,
        turnLimit: 30,
        victoryConditions: ['destroy_all'],
        optionalRules: [],
      },
      [
        makeUnit('host-0', GameSide.Player),
        makeUnit('guest-0', GameSide.Opponent),
      ],
      {
        id: 'match-1',
        createdAt: '2026-04-30T00:00:00.000Z',
        hostPeerId: HOST,
        guestPeerId: GUEST,
        sideOwners: { [GameSide.Player]: HOST, [GameSide.Opponent]: GUEST },
      },
    );
    session = startGame(session, GameSide.Player);
    session = rollInitiative(session, GameSide.Player, () => 6);
    session = advancePhase(session);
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
        movementGrid: grid,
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
