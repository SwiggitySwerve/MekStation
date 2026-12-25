/** When the computer withdraws a unit, through `BotPlayer` and the reducer. */

import { describe, it, expect } from '@jest/globals';

import { BotPlayer } from '@/simulation/ai/BotPlayer';
import {
  DEFAULT_BEHAVIOR,
  type IAIUnitState,
  type IWeapon,
  type RetreatEdge,
} from '@/simulation/ai/types';
import { SeededRandom } from '@/simulation/core/SeededRandom';
import {
  Facing,
  GamePhase,
  GameSide,
  GameStatus,
  LockState,
  MovementType,
  type IGameSession,
  type IUnitGameState,
} from '@/types/gameplay';
import { createInitialUnitState } from '@/utils/gameplay/gameState/initialization';

// ---------------------------------------------------------------------------
// Test fixtures
// ---------------------------------------------------------------------------

const FULL_STRUCTURE = {
  head: 3,
  ct: 8,
  lt: 6,
  rt: 6,
  la: 4,
  ra: 4,
  ll: 6,
  rl: 6,
};

function makeAIUnit(
  unitId: string,
  position: { q: number; r: number },
  weapons: IWeapon[] = [],
  overrides: Partial<IAIUnitState> = {},
): IAIUnitState {
  return {
    unitId,
    position,
    facing: Facing.North,
    heat: 0,
    weapons,
    ammo: {},
    destroyed: false,
    gunnery: 4,
    movementType: MovementType.Stationary,
    hexesMoved: 0,
    ...overrides,
  };
}

function makeUnitGameState(
  id: string,
  side: GameSide,
  position: { q: number; r: number },
  overrides: Partial<IUnitGameState> = {},
): IUnitGameState {
  return {
    id,
    side,
    position,
    facing: Facing.North,
    heat: 0,
    movementThisTurn: MovementType.Stationary,
    hexesMovedThisTurn: 0,
    armor: { head: 9, ct: 12, lt: 10, rt: 10, la: 8, ra: 8, ll: 10, rl: 10 },
    structure: { ...FULL_STRUCTURE },
    startingInternalStructure: { ...FULL_STRUCTURE },
    destroyedLocations: [],
    destroyedEquipment: [],
    ammo: {},
    pilotWounds: 0,
    pilotConscious: true,
    destroyed: false,
    lockState: LockState.Pending,
    ...overrides,
  };
}

function makeMockSession(
  units: IUnitGameState[],
  overrides: Partial<IGameSession> = {},
): IGameSession {
  const unitsRecord: Record<string, IUnitGameState> = {};
  for (const u of units) unitsRecord[u.id] = u;
  const config = {
    mapRadius: 5,
    turnLimit: 20,
    victoryConditions: ['elimination'],
    optionalRules: [],
  };
  return {
    id: 'test-session',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    config,
    units: units.map((u) => ({
      id: u.id,
      name: u.id,
      side: u.side,
      unitRef: u.id,
      pilotRef: 'default',
      gunnery: 4,
      piloting: 5,
    })),
    events: [],
    currentState: {
      gameId: 'test-session',
      status: GameStatus.Active,
      phase: GamePhase.Movement,
      turn: 1,
      activationIndex: 0,
      units: unitsRecord,
      turnEvents: [],
    },
    ...overrides,
  } as IGameSession;
}

describe('add-bot-retreat-behavior — compliance', () => {
  // -------------------------------------------------------------------------
  // Task 1.2 / 1.3: defaults + replay parity
  // -------------------------------------------------------------------------
  describe('IUnitGameState retreat defaults (task 1.2 / 1.3)', () => {
    it('createInitialUnitState seeds isRetreating=false, retreatTargetEdge=undefined, hasRetreated=false', () => {
      const state = createInitialUnitState(
        {
          id: 'u1',
          name: 'Test',
          side: GameSide.Player,
          unitRef: 'mech-1',
          pilotRef: 'p1',
          gunnery: 4,
          piloting: 5,
        },
        { q: 0, r: 0 },
      );
      expect(state.isRetreating).toBe(false);
      expect(state.retreatTargetEdge).toBeUndefined();
      expect(state.hasRetreated).toBe(false);
      expect(state.startingInternalStructure).toEqual({});
    });
  });

  describe('when the computer withdraws a unit', () => {
    const evaluate = (
      damage: Partial<IUnitGameState>,
      retreatEdge: RetreatEdge = 'east',
      seen: Partial<IAIUnitState> = {},
    ) =>
      new BotPlayer(new SeededRandom(1), {
        ...DEFAULT_BEHAVIOR,
        retreatEdge,
      }).evaluateRetreat(
        makeAIUnit('u1', { q: 0, r: 0 }, [], seen),
        makeMockSession([
          makeUnitGameState('u1', GameSide.Player, { q: 0, r: 0 }, damage),
        ]),
      );
    const crippled = { pilotWounds: 4 };

    it('sends a crippled unit to its edge', () => {
      expect(evaluate(crippled)?.payload).toEqual({
        unitId: 'u1',
        edge: 'east',
        reason: 'crippled',
      });
    });

    it('keeps a unit fighting that lost half its structure but is not crippled', () => {
      const structure = { ...FULL_STRUCTURE, ct: 0, lt: 0, rt: 0, ll: 0 };
      expect(evaluate({ structure })).toBeNull();
    });

    it('orders it once', () => {
      expect(evaluate(crippled, 'west', { isRetreating: true })).toBeNull();
    });

    it("never for a player that has no edge ('none')", () => {
      expect(evaluate(crippled, 'none')).toBeNull();
    });
  });
});
