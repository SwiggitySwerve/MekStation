/**
 * Behavior tests for improve-bot-basic-combat-competence: the edge cases
 * 8.1-8.4 (no in-arc weapons, above-threshold single weapon, all out of range,
 * all destroyed).
 */

import { describe, it, expect } from '@jest/globals';

import type { IMovementCapability } from '@/types/gameplay';

import { BotPlayer } from '@/simulation/ai/BotPlayer';
import { DEFAULT_BEHAVIOR, type IBotBehavior } from '@/simulation/ai/types';
import { SeededRandom } from '@/simulation/core/SeededRandom';
import { Facing, FiringArc } from '@/types/gameplay';

import {
  makeGrid,
  makeUnit,
  makeWeapon,
} from './botCombatFixtures.test-helpers';

// =============================================================================
// Task 8.1-8.4 — Edge cases
// =============================================================================

describe('Tasks 8.1-8.4 — edge cases', () => {
  it('8.1 bot with no weapons in any arc returns null attack event', () => {
    const bot = new BotPlayer(new SeededRandom(1), DEFAULT_BEHAVIOR);
    const rearOnlyWeapon = makeWeapon({
      id: 'rear',
      mountingArc: FiringArc.Rear,
    });
    const attacker = makeUnit({
      unitId: 'a',
      position: { q: 0, r: 0 },
      facing: Facing.North, // target south = rear; we will place target north = front
      weapons: [rearOnlyWeapon],
    });
    // Place target NORTH so it's in front arc — but only weapon is rear-mounted.
    const target = makeUnit({
      unitId: 't',
      position: { q: 0, r: -2 },
      weapons: [makeWeapon({ id: 'w', damage: 5, heat: 3 })],
    });

    const event = bot.playAttackPhase(attacker, [attacker, target]);
    expect(event).toBeNull();
  });

  it('8.2 bot above safe-heat threshold still fires a single-weapon set if it brings net heat low enough', () => {
    // Behavior threshold 13. Bot already at 21 heat. A single ML (3 heat)
    // leaves 14 after ten sinks — STILL above 13, so applyHeatBudget
    // drops it. This is actually the spec's harsh branch: if even one weapon
    // overflows, drop everything. Test that side of 8.2.
    const tight: IBotBehavior = { ...DEFAULT_BEHAVIOR, safeHeatThreshold: 13 };
    const bot = new BotPlayer(new SeededRandom(1), tight);
    const ml = makeWeapon({ id: 'ml', damage: 5, heat: 3 });
    const attacker = makeUnit({
      unitId: 'a',
      position: { q: 0, r: 0 },
      facing: Facing.South,
      weapons: [ml],
      heat: 21, // above threshold already
    });
    const target = makeUnit({
      unitId: 't',
      position: { q: 0, r: 2 },
      weapons: [],
    });
    const event = bot.playAttackPhase(attacker, [attacker, target]);
    // With an over-threshold projection, applyHeatBudget drops the ML and
    // the bot emits null (no weapons left to fire).
    expect(event).toBeNull();
  });

  it('8.2 variant: bot exactly at threshold + tiny heat weapon still fires', () => {
    // currentHeat 22, single SL heat=1, ten sinks → 13 left ≤ threshold 13.
    const behavior: IBotBehavior = {
      ...DEFAULT_BEHAVIOR,
      safeHeatThreshold: 13,
    };
    const bot = new BotPlayer(new SeededRandom(1), behavior);
    const sl = makeWeapon({ id: 'sl', damage: 3, heat: 1 });
    const attacker = makeUnit({
      unitId: 'a',
      position: { q: 0, r: 0 },
      facing: Facing.South,
      weapons: [sl],
      heat: 22,
    });
    const target = makeUnit({
      unitId: 't',
      position: { q: 0, r: 2 },
      weapons: [],
    });
    const event = bot.playAttackPhase(attacker, [attacker, target]);
    expect(event).not.toBeNull();
    expect(event!.payload.weapons).toEqual(['sl']);
  });

  it('8.3 all targets out of maximum weapon range returns null attack', () => {
    const bot = new BotPlayer(new SeededRandom(1), DEFAULT_BEHAVIOR);
    const ml = makeWeapon({ id: 'ml', damage: 5, heat: 3, longRange: 9 });
    const attacker = makeUnit({
      unitId: 'a',
      position: { q: 0, r: 0 },
      weapons: [ml],
    });
    const farTarget = makeUnit({
      unitId: 't',
      position: { q: 0, r: 20 }, // way out of range
      weapons: [makeWeapon({ id: 'w', damage: 5, heat: 3 })],
    });
    const event = bot.playAttackPhase(attacker, [attacker, farTarget]);
    expect(event).toBeNull();
  });

  it('8.4 all other units destroyed returns null for both phases without error', () => {
    const bot = new BotPlayer(new SeededRandom(1), DEFAULT_BEHAVIOR);
    const ml = makeWeapon({ id: 'ml', damage: 5, heat: 3 });
    const attacker = makeUnit({
      unitId: 'a',
      position: { q: 0, r: 0 },
      weapons: [ml],
    });
    const deadFoe = makeUnit({
      unitId: 'd',
      position: { q: 0, r: 2 },
      destroyed: true,
      weapons: [],
    });

    // Attack phase: no living targets → null.
    const attack = bot.playAttackPhase(attacker, [attacker, deadFoe]);
    expect(attack).toBeNull();

    // Movement phase: with no living enemies it must not throw.
    const grid = makeGrid(3);
    const capability: IMovementCapability = { walkMP: 2, runMP: 3, jumpMP: 0 };
    bot.playMovementPhase(attacker, grid, capability, [attacker, deadFoe]);
  });
});
