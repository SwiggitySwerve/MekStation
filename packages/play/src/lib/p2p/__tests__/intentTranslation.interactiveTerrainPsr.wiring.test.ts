/**
 * P2P host intent translation queues the terrain PSR once, between the
 * movement declaration and its lock.
 */
import { describe, expect, it, jest } from '@jest/globals';

import type { BotPlayer } from '@/simulation/ai/BotPlayer';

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
  type Facing,
  GameEventType,
  GamePhase,
  GameSide,
  MovementType,
  PSRTrigger,
  type IGameEvent,
  type IGameSession,
  type IHexCoordinate,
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
  const OPPONENT_ID = 'opponent-1';
  const PLAYER_ID = 'player-1';

  function aiSession(): IGameSession {
    let session = createGameSession(
      {
        mapRadius: 6,
        turnLimit: 30,
        victoryConditions: ['elimination'],
        optionalRules: [],
      },
      [
        makeUnit(PLAYER_ID, GameSide.Player),
        makeUnit(OPPONENT_ID, GameSide.Opponent),
      ],
    );
    session = startGame(session, GameSide.Player);
    session = rollInitiative(session, GameSide.Opponent, () => 6);
    return advancePhase(session);
  }

  function stubBot(
    unitId: string,
    to: IHexCoordinate,
    from: IHexCoordinate,
    facing: Facing,
  ): BotPlayer {
    return {
      evaluateRetreat: jest.fn(() => null),
      playMovementPhase: jest.fn((aiUnit: { unitId: string }) =>
        aiUnit.unitId === unitId
          ? {
              type: GameEventType.MovementDeclared,
              payload: {
                unitId,
                from,
                to,
                facing,
                movementType: MovementType.Walk,
                mpUsed: 1,
                heatGenerated: 1,
              },
            }
          : null,
      ),
    } as unknown as BotPlayer;
  }

  function waterOneHexAhead(session: IGameSession, unitId: string) {
    const unit = session.currentState.units[unitId];
    const to = { q: unit.position.q, r: unit.position.r + 1 };
    return {
      from: unit.position,
      to,
      facing: unit.facing,
      grid: makeGrid({ [`${to.q},${to.r}`]: WATER_1 }),
    };
  }

  function unitEvents(events: readonly IGameEvent[], unitId: string) {
    return events
      .filter(
        (event) => (event.payload as { unitId?: string }).unitId === unitId,
      )
      .map((event) => event.type);
  }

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
