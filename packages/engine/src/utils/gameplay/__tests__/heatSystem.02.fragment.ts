import {
  GameEventType,
  GamePhase,
  GameSide,
  type IGameEvent,
  type IGameUnit,
  type IComponentDamageState,
  type IHeatPayload,
} from '@/types/gameplay';

import {
  createGameSession,
  startGame,
  advancePhase,
  resolveHeatPhase,
} from '../gameSession';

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

/**
 * Injects component damage into a unit by appending CriticalHitResolved events.
 * This survives deriveState replay.
 */
function setComponentDamage(
  session: ReturnType<typeof setupGameAtHeatPhase>,
  unitId: string,
  damage: Partial<IComponentDamageState>,
) {
  let currentSession = session;

  const damageEntries: Array<{ componentType: string; count: number }> = [];
  if (damage.engineHits)
    damageEntries.push({ componentType: 'engine', count: damage.engineHits });
  if (damage.heatSinksDestroyed)
    damageEntries.push({
      componentType: 'heat_sink',
      count: damage.heatSinksDestroyed,
    });
  if (damage.lifeSupport)
    damageEntries.push({
      componentType: 'life_support',
      count: damage.lifeSupport,
    });
  if (damage.gyroHits)
    damageEntries.push({ componentType: 'gyro', count: damage.gyroHits });
  if (damage.sensorHits)
    damageEntries.push({ componentType: 'sensor', count: damage.sensorHits });

  for (const entry of damageEntries) {
    for (let i = 0; i < entry.count; i++) {
      const event: IGameEvent = {
        id: `crit-inject-${unitId}-${entry.componentType}-${i}`,
        gameId: currentSession.id,
        sequence: currentSession.events.length,
        timestamp: new Date().toISOString(),
        type: GameEventType.CriticalHitResolved,
        turn: currentSession.currentState.turn,
        phase: GamePhase.Heat,
        actorId: unitId,
        payload: {
          unitId,
          location: 'center_torso',
          slotIndex: i,
          componentType: entry.componentType,
          componentName: entry.componentType,
          effect: `${entry.componentType}_hit`,
          destroyed: false,
        },
      };
      const events = [...currentSession.events, event];
      const { deriveState } = require('../gameState');
      const currentState = deriveState(currentSession.id, events);
      currentSession = { ...currentSession, events, currentState };
    }
  }

  return currentSession;
}

// =============================================================================
// constants/heat.ts Formula Tests
// =============================================================================

describe('resolveHeatPhase', () => {
  describe('basic heat dissipation', () => {
    it('dissipates heat using unit heat sinks', () => {
      let session = setupGameAtHeatPhase();
      session = setUnitHeat(session, 'unit-1', 15);

      session = resolveHeatPhase(session);

      // unit-1 has 20 heat sinks, so 15 - 20 = 0 (clamped)
      expect(session.currentState.units['unit-1'].heat).toBe(0);
    });

    it('does not go below 0 heat', () => {
      let session = setupGameAtHeatPhase();
      session = setUnitHeat(session, 'unit-1', 5);

      session = resolveHeatPhase(session);

      expect(session.currentState.units['unit-1'].heat).toBe(0);
    });
  });

  describe('engine critical hit heat generation (Task 7.9)', () => {
    it('adds +5 heat per engine hit', () => {
      let session = setupGameAtHeatPhase();
      session = setUnitHeat(session, 'unit-1', 0);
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
      session = setUnitHeat(session, 'unit-2', 0);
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
