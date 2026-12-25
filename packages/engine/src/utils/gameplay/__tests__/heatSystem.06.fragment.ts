import {
  GameEventType,
  GamePhase,
  GameSide,
  type IGameEvent,
  type IGameUnit,
  type IHeatPayload,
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

describe('Water Cooling (Task 5.3)', () => {
  it('depth-2 water adds +6 dissipation via getWaterDepth option', () => {
    let session = setupGameAtHeatPhase();
    // unit-2 has 10 single HS → base 10 dissipation. With depth 2 water:
    // 10 working sinks plus 6 cooling leave 1 heat from 17.
    session = setUnitHeat(session, 'unit-2', 17);

    session = resolveHeatPhase(session, createDiceRoller(12), {
      getWaterDepth: (unitId) => (unitId === 'unit-2' ? 2 : 0),
    });

    expect(session.currentState.units['unit-2'].heat).toBe(1);

    const dissipationEvents = session.events.filter(
      (e) => e.type === GameEventType.HeatDissipated && e.actorId === 'unit-2',
    );
    expect(dissipationEvents).toHaveLength(1);
    const payload = dissipationEvents[0].payload as IHeatPayload;
    // Negative delta representation
    expect(payload.amount).toBe(-16);
    expect(payload.breakdown?.baseDissipation).toBe(10);
    expect(payload.breakdown?.waterBonus).toBe(6);
  });

  it('depth-1 water adds +2 dissipation', () => {
    let session = setupGameAtHeatPhase();
    session = setUnitHeat(session, 'unit-2', 15);

    session = resolveHeatPhase(session, createDiceRoller(12), {
      getWaterDepth: (unitId) => (unitId === 'unit-2' ? 1 : 0),
    });

    // 10 HS + 2 water = 12 dissipation. 15 - 12 = 3.
    expect(session.currentState.units['unit-2'].heat).toBe(3);
    const dissipationEvents = session.events.filter(
      (e) => e.type === GameEventType.HeatDissipated && e.actorId === 'unit-2',
    );
    const payload = dissipationEvents[0].payload as IHeatPayload;
    expect(payload.breakdown?.waterBonus).toBe(2);
  });

  it('no getWaterDepth option → zero water bonus (back-compat)', () => {
    let session = setupGameAtHeatPhase();
    session = setUnitHeat(session, 'unit-2', 15);

    session = resolveHeatPhase(session, createDiceRoller(12));

    // No water bonus: 15 - 10 = 5.
    expect(session.currentState.units['unit-2'].heat).toBe(5);
    const dissipationEvents = session.events.filter(
      (e) => e.type === GameEventType.HeatDissipated && e.actorId === 'unit-2',
    );
    const payload = dissipationEvents[0].payload as IHeatPayload;
    expect(payload.breakdown?.waterBonus).toBe(0);
  });
});
