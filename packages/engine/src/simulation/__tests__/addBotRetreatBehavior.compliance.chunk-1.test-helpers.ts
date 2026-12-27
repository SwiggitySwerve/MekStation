/** When the computer withdraws a unit, through `BotPlayer` and the reducer. */

import { describe, it, expect } from '@jest/globals';

import { BotPlayer } from '@/simulation/ai/BotPlayer';
import {
  DEFAULT_BEHAVIOR,
  type IAIUnitState,
  type RetreatEdge,
} from '@/simulation/ai/types';
import { SeededRandom } from '@/simulation/core/SeededRandom';
import { GameSide, type IUnitGameState } from '@/types/gameplay';
import { createInitialUnitState } from '@/utils/gameplay/gameState/initialization';

import {
  FULL_STRUCTURE,
  makeAIUnit,
  makeMockSession,
  makeUnitGameState,
} from './addBotRetreatBehavior.fixtures.test-helpers';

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
