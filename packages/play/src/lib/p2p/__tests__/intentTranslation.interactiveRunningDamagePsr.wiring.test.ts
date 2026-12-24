/**
 * P2P host intent translation queues the running-with-damage PSR the way the
 * interactive session path does.
 */
import { describe, expect, it, jest } from '@jest/globals';

import type { BotPlayer } from '@/simulation/ai/BotPlayer';

import {
  HIP_AND_GYRO,
  withDamage,
  makeGrid,
  makeUnit,
  psrTuples,
  type IDamageSpec,
} from '@/engine/__tests__/interactiveRunningDamagePsr.test-helpers';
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
import {
  advancePhase,
  appendEvent,
  createGameSession,
  isOwnedGameSession,
  rollInitiative,
  startGame,
} from '@/utils/gameplay/gameSession';

describe('running-with-damage PSRs on the AI, engine and P2P paths', () => {
  const OPPONENT_ID = 'opponent-1';
  const PLAYER_ID = 'player-1';

  function aiSession(damage: IDamageSpec): IGameSession {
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
    session = advancePhase(session);
    return withDamage(session, OPPONENT_ID, damage);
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
                movementType: MovementType.Run,
                mpUsed: 1,
                heatGenerated: 2,
              },
            }
          : null,
      ),
    } as unknown as BotPlayer;
  }

  function oneHexAhead(session: IGameSession, unitId: string) {
    const unit = session.currentState.units[unitId];
    return {
      from: unit.position,
      to: { q: unit.position.q, r: unit.position.r + 1 },
      facing: unit.facing,
      grid: makeGrid(),
    };
  }

  function unitEvents(events: readonly IGameEvent[], unitId: string) {
    return events
      .filter(
        (event) => (event.payload as { unitId?: string }).unitId === unitId,
      )
      .map((event) => event.type);
  }

  it('R-7 P2P host translation emits the same declare, PSR, lock events as the session path', () => {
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
        movementGrid: makeGrid(),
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
