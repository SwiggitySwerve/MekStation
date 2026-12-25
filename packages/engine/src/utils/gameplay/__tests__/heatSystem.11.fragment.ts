import {
  GameEventType,
  GamePhase,
  GameSide,
  type IGameEvent,
  type IGameUnit,
  type IShutdownCheckPayload,
  type IPSRTriggeredPayload,
  PSRTrigger,
} from '@/types/gameplay';

import {
  createGameSession,
  startGame,
  advancePhase,
  resolveHeatPhase,
  type DiceRoller,
} from '../gameSession';

// =============================================================================
// Test Helpers
// =============================================================================

function createDiceRoller(total: number): DiceRoller {
  return () => ({
    dice: [Math.ceil(total / 2), Math.floor(total / 2)] as readonly number[],
    total,
    isSnakeEyes: total === 2,
    isBoxcars: total === 12,
  });
}

function createTestUnits(): IGameUnit[] {
  return [
    {
      id: 'unit-1',
      name: 'Atlas AS7-D',
      side: GameSide.Player,
      unitRef: 'atlas',
      pilotRef: 'pilot-1',
      gunnery: 4,
      piloting: 5,
      heatSinks: 20,
    },
    {
      id: 'unit-2',
      name: 'Hunchback HBK-4G',
      side: GameSide.Opponent,
      unitRef: 'hunchback',
      pilotRef: 'pilot-2',
      gunnery: 4,
      piloting: 5,
      heatSinks: 10,
    },
  ];
}

function setupGameAtHeatPhase() {
  const config = {
    mapRadius: 10,
    turnLimit: 10,
    victoryConditions: ['destruction'],
    optionalRules: [],
  };

  let session = createGameSession(config, createTestUnits());
  session = startGame(session, GameSide.Player);

  // Advance through Initiative -> Movement -> WeaponAttack -> PhysicalAttack -> Heat
  session = advancePhase(session); // -> Movement
  session = advancePhase(session); // -> WeaponAttack
  session = advancePhase(session); // -> PhysicalAttack
  session = advancePhase(session); // -> Heat

  return session;
}

/**
 * Injects heat into a unit by appending a HeatGenerated event.
 * This survives deriveState replay (unlike direct state mutation).
 */
function setUnitHeat(
  session: ReturnType<typeof setupGameAtHeatPhase>,
  unitId: string,
  targetHeat: number,
) {
  const currentHeat = session.currentState.units[unitId]?.heat ?? 0;
  const delta = targetHeat - currentHeat;
  if (delta <= 0) return session;

  const event: IGameEvent = {
    id: `heat-inject-${unitId}`,
    gameId: session.id,
    sequence: session.events.length,
    timestamp: new Date().toISOString(),
    type: GameEventType.HeatGenerated,
    turn: session.currentState.turn,
    phase: GamePhase.Heat,
    actorId: unitId,
    payload: {
      unitId,
      amount: delta,
      source: 'external' as const,
      newTotal: targetHeat,
    },
  };

  const events = [...session.events, event];
  const { deriveState } = require('../gameState');
  const currentState = deriveState(session.id, events);

  return { ...session, events, currentState };
}

// =============================================================================
// constants/heat.ts Formula Tests
// =============================================================================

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

    it('shuts down when roll fails', () => {
      let session = setupGameAtHeatPhase();
      session = setUnitHeat(session, 'unit-2', 25); // After dissipation: 15, TN=4

      // Roll 3 — fails TN 4
      session = resolveHeatPhase(session, createDiceRoller(3));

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
      let session = setupGameAtHeatPhase();
      session = setUnitHeat(session, 'unit-2', 25);

      session = resolveHeatPhase(session, createDiceRoller(3));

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
