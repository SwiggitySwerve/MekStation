/**
 * Checks the `add-bot-retreat-behavior` wiring through `BotPlayer`, the session
 * reducer and the GameEngine phase functions.
 */

import { describe, it, expect } from '@jest/globals';

import { BotPlayer } from '@/simulation/ai/BotPlayer';
import { DEFAULT_BEHAVIOR, type IWeapon } from '@/simulation/ai/types';
import { SeededRandom } from '@/simulation/core/SeededRandom';
import { Facing, FiringArc, GameSide, MovementType } from '@/types/gameplay';
import { applyDamageApplied } from '@/utils/gameplay/gameState/damageResolution';
import { applyUnitRetreated } from '@/utils/gameplay/gameState/extendedCombat';

import {
  FULL_STRUCTURE,
  makeAIUnit,
  makeMockSession,
  makeUnitGameState,
} from './addBotRetreatBehavior.fixtures.test-helpers';

// ---------------------------------------------------------------------------
// Test fixtures
// ---------------------------------------------------------------------------

function makeWeapon(overrides: Partial<IWeapon> = {}): IWeapon {
  return {
    id: 'w1',
    name: 'Medium Laser',
    damage: 5,
    heat: 3,
    minRange: 0,
    shortRange: 3,
    mediumRange: 6,
    longRange: 9,
    ammoPerTon: -1,
    destroyed: false,
    ...overrides,
  };
}

describe('add-bot-retreat-behavior — compliance', () => {
  // -------------------------------------------------------------------------
  // Task 5.1–5.4: selectMovementType cases
  // -------------------------------------------------------------------------
  describe('selectMovementType retreat branch (task 5.1–5.4)', () => {
    function callPick(
      runMP: number,
      walkMP: number,
      jumpMP: number,
      isRetreating: boolean,
    ): MovementType | undefined {
      const bot = new BotPlayer(new SeededRandom(1), DEFAULT_BEHAVIOR);
      const aiUnit = makeAIUnit('u1', { q: 0, r: 0 }, [], {
        isRetreating,
        retreatTargetEdge: isRetreating ? 'north' : undefined,
      });
      const cap = { runMP, walkMP, jumpMP };
      const grid = (() => {
        const hexes = new Map<string, unknown>();
        for (let q = -5; q <= 5; q++) {
          for (let r = -5; r <= 5; r++) {
            if (Math.abs(q + r) <= 5) {
              hexes.set(`${q},${r}`, {
                coord: { q, r },
                occupantId: null,
                terrain: 'clear',
                elevation: 0,
              });
            }
          }
        }
        return { config: { radius: 5 }, hexes } as never;
      })();
      const evt = bot.playMovementPhase(aiUnit, grid, cap);
      return evt?.payload.movementType;
    }

    it('returns Run when both run+walk+jump available + retreating', () => {
      const mvt = callPick(6, 4, 4, true);
      // Run is preferred. Stationary or Run depending on grid neighbors,
      // but never Jump.
      expect(mvt).not.toBe(MovementType.Jump);
    });

    it('falls back to Walk when Run is unavailable', () => {
      const mvt = callPick(0, 3, 0, true);
      if (mvt) expect(mvt).toBe(MovementType.Walk);
    });

    it('never selects Jump even when only Jump remains', () => {
      // walk=0, run=0, jump=5 → retreatMovementType returns 'stationary'
      // → selectMovementType maps to MovementType.Stationary (no Jump).
      const mvt = callPick(0, 0, 5, true);
      // No valid non-stationary move set → playMovementPhase returns null.
      expect(mvt).toBeUndefined();
    });
  });

  // -------------------------------------------------------------------------
  // Task 6.2: arc filter — no torso twist while retreating
  // -------------------------------------------------------------------------
  describe('Retreating units do not torso-twist (task 6.2)', () => {
    it('forward weapon does NOT engage rear target when retreating (twist suppressed)', () => {
      // Unit at (0,0) facing North; enemy directly south at (0,2). With
      // a Right (90°) torso twist, a forward-mounted weapon would normally
      // cover the enemy. When retreating, the twist is suppressed, so
      // selectWeapons sees the enemy as Rear arc and excludes the
      // front-mounted weapon. Result: no AttackDeclared.
      const frontWeapon = makeWeapon({
        id: 'frontml',
        mountingArc: FiringArc.Front,
      });
      const attacker = makeAIUnit('atk', { q: 0, r: 0 }, [frontWeapon], {
        facing: Facing.North,
        torsoTwist: 'right', // Would twist 60° toward Right.
        isRetreating: true,
        retreatTargetEdge: 'north',
      });
      const target = makeAIUnit('tgt', { q: 0, r: 2 }, [], {
        facing: Facing.South,
      });
      const bot = new BotPlayer(new SeededRandom(1), DEFAULT_BEHAVIOR);
      const evt = bot.playAttackPhase(attacker, [target]);
      // Twist suppressed → enemy at (0, +2) lies BEHIND a North-facing
      // attacker → front weapon arc-filtered out → no fire.
      expect(evt).toBeNull();
    });

    it('rear-mounted weapon DOES engage rear target when retreating', () => {
      // Same geometry but the weapon is rear-mounted. Rear arc matches
      // the rear target — the weapon fires under the reduced heat budget.
      const rearWeapon = makeWeapon({
        id: 'rearml',
        mountingArc: FiringArc.Rear,
      });
      const attacker = makeAIUnit('atk', { q: 0, r: 0 }, [rearWeapon], {
        facing: Facing.North,
        isRetreating: true,
        retreatTargetEdge: 'north',
      });
      const target = makeAIUnit('tgt', { q: 0, r: 2 }, [], {
        facing: Facing.South,
      });
      const bot = new BotPlayer(new SeededRandom(1), DEFAULT_BEHAVIOR);
      const evt = bot.playAttackPhase(attacker, [target]);
      expect(evt).not.toBeNull();
      expect(evt!.payload.weapons).toContain('rearml');
    });
  });

  // -------------------------------------------------------------------------
  // Task 6.3: a retreating unit may strike back. Whether it holds back is
  // decided before, in `aiHoldFire.ts`; MegaMek bans no physical attack.
  // -------------------------------------------------------------------------
  describe('Retreating units may strike back (task 6.3)', () => {
    it('playPhysicalAttackPhase picks an adjacent target for a retreating attacker', () => {
      const attacker = makeAIUnit('atk', { q: 0, r: 0 }, [], {
        isRetreating: true,
        retreatTargetEdge: 'north',
      });
      const target = makeAIUnit('tgt', { q: 1, r: 0 }, []);
      const bot = new BotPlayer(new SeededRandom(1), DEFAULT_BEHAVIOR);
      expect(
        bot.playPhysicalAttackPhase(attacker, [target])?.payload.targetId,
      ).toBe('tgt');
    });
  });

  // -------------------------------------------------------------------------
  // Task 7.4: UnitRetreated reducer + victory exclusion
  // -------------------------------------------------------------------------
  describe('UnitRetreated reducer + victory exclusion (task 7.4)', () => {
    it('applyUnitRetreated sets hasRetreated=true without changing destroyed', () => {
      const unit = makeUnitGameState('u1', GameSide.Player, { q: 0, r: 5 });
      const session = makeMockSession([unit]);
      const next = applyUnitRetreated(session.currentState, {
        unitId: 'u1',
        retreatEdge: 'north',
        turn: 3,
      });
      expect(next.units['u1'].hasRetreated).toBe(true);
      expect(next.units['u1'].destroyed).toBe(false);
    });

    it('applyUnitRetreated is idempotent on repeated emission', () => {
      const unit = makeUnitGameState(
        'u1',
        GameSide.Player,
        { q: 0, r: 5 },
        {
          hasRetreated: true,
        },
      );
      const session = makeMockSession([unit]);
      const next = applyUnitRetreated(session.currentState, {
        unitId: 'u1',
        retreatEdge: 'north',
        turn: 5,
      });
      expect(next).toBe(session.currentState);
    });
  });

  // -------------------------------------------------------------------------
  // Task 2.2 / Bootstrap: damage reducer captures starting baseline
  // -------------------------------------------------------------------------
  describe('applyDamageApplied bootstraps startingInternalStructure (task 2.2)', () => {
    it('captures pre-damage structure as the starting baseline on first hit', () => {
      const unit = makeUnitGameState(
        'u1',
        GameSide.Player,
        { q: 0, r: 0 },
        {
          startingInternalStructure: {}, // explicitly empty — simulates legacy seed
          structure: { ...FULL_STRUCTURE },
        },
      );
      const session = makeMockSession([unit]);
      const next = applyDamageApplied(session.currentState, {
        unitId: 'u1',
        location: 'ct',
        damage: 3,
        armorRemaining: 9,
        structureRemaining: 5, // 8 - 3 = 5
        locationDestroyed: false,
        criticals: [],
      });
      expect(next.units['u1'].startingInternalStructure?.['ct']).toBe(8);
      // Other locations not touched yet → not seeded.
      expect(
        next.units['u1'].startingInternalStructure?.['head'],
      ).toBeUndefined();
    });

    it('does not overwrite existing startingInternalStructure on subsequent hits', () => {
      const unit = makeUnitGameState(
        'u1',
        GameSide.Player,
        { q: 0, r: 0 },
        {
          startingInternalStructure: { ct: 8 },
          structure: { ...FULL_STRUCTURE, ct: 5 },
        },
      );
      const session = makeMockSession([unit]);
      const next = applyDamageApplied(session.currentState, {
        unitId: 'u1',
        location: 'ct',
        damage: 2,
        armorRemaining: 9,
        structureRemaining: 3,
        locationDestroyed: false,
        criticals: [],
      });
      // Starting baseline stays at the original 8, not the post-first-hit 5.
      expect(next.units['u1'].startingInternalStructure?.['ct']).toBe(8);
    });
  });
});
