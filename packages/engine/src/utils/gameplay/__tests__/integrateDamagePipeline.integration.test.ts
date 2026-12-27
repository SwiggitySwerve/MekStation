/**
 * Damage → critical-hit checks on the resolvers alone: the payload of one forced
 * critical, and repeatability of two independent runs on a fixed die sequence.
 *
 * They stop below a game session, so they check no session event order, no
 * `ComponentDestroyed` payload and no side-torso cascade.
 */

import type { CombatLocation } from '@/types/gameplay';

import type { CriticalHitEvent } from '../criticalHitResolution';
import type { IUnitDamageState } from '../damage';
import type { D6Roller } from '../diceTypes';

import { buildDefaultComponentDamageState as emptyComponentDamage } from '../componentDamage';
import {
  buildDefaultCriticalSlotManifest,
  resolveCriticalHits,
} from '../criticalHitResolution';
import { resolveDamage } from '../damage';

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

function baseState(
  overrides: Partial<IUnitDamageState> = {},
): IUnitDamageState {
  return {
    armor: {
      head: 9,
      center_torso: 20,
      left_torso: 15,
      right_torso: 15,
      left_arm: 10,
      right_arm: 10,
      left_leg: 12,
      right_leg: 12,
      center_torso_rear: 0,
      left_torso_rear: 0,
      right_torso_rear: 0,
    },
    rearArmor: { center_torso: 8, left_torso: 6, right_torso: 6 },
    structure: {
      head: 3,
      center_torso: 16,
      left_torso: 12,
      right_torso: 12,
      left_arm: 8,
      right_arm: 8,
      left_leg: 12,
      right_leg: 12,
      center_torso_rear: 16,
      left_torso_rear: 12,
      right_torso_rear: 12,
    },
    destroyedLocations: [],
    pilotWounds: 0,
    pilotConscious: true,
    destroyed: false,
    ...overrides,
  };
}

/**
 * Build a seeded d6 roller that consumes from a fixed sequence. Used to
 * drive both `resolveCriticalHits` invocations into identical outcomes
 * for replay-determinism tests (task 12.3).
 */
function seededRoller(sequence: readonly number[]): D6Roller {
  let i = 0;
  return () => {
    if (i >= sequence.length) {
      throw new Error(
        `seededRoller exhausted (requested index ${i}, only ${sequence.length} provided)`,
      );
    }
    const v = sequence[i];
    i += 1;
    return v;
  };
}

describe('integrate-damage-pipeline smoke (task 14.5)', () => {
  it('a forced engine crit produces a critical_hit_resolved event carrying componentType + slotIndex', () => {
    const manifest = buildDefaultCriticalSlotManifest();

    // Force exactly one crit; seeded roller drives the slot selection
    // deterministically. CT engine slots are indices 0..2 and 7..9 —
    // the selector samples uniformly from occupied non-destroyed slots.
    const crit = resolveCriticalHits(
      'unit-x',
      'center_torso' as CombatLocation,
      manifest,
      emptyComponentDamage(),
      seededRoller([1, 1, 1, 1, 1, 1, 1, 1]),
      /* forceCrits */ 1,
    );

    const resolved = crit.events.find(
      (e) => e.type === 'critical_hit_resolved',
    ) as Extract<CriticalHitEvent, { type: 'critical_hit_resolved' }>;
    expect(resolved).toBeDefined();
    expect(resolved.payload).toEqual(
      expect.objectContaining({
        unitId: 'unit-x',
        location: 'center_torso',
        slotIndex: expect.any(Number),
        componentType: expect.any(String),
        componentName: expect.any(String),
        destroyed: true,
      }),
    );
    expect(resolved.payload.slotIndex).toBeGreaterThanOrEqual(0);
  });
});

// ---------------------------------------------------------------------------
// Task 12.3 — replay determinism
// ---------------------------------------------------------------------------

describe('integrate-damage-pipeline replay determinism (task 12.3)', () => {
  it('identical seeded rollers produce identical unit state AND event streams', () => {
    const sequence = [3, 4, 2, 5, 6, 1, 3, 4, 2, 5];

    // Each run gets its own inputs and a fresh roller over the same sequence.
    const run = () => {
      const state = baseState({
        armor: { ...baseState().armor, center_torso: 0 },
        structure: { ...baseState().structure, center_torso: 4 },
      });
      const { state: damaged, result } = resolveDamage(
        state,
        'center_torso' as CombatLocation,
        6,
      );
      const crit = resolveCriticalHits(
        'u',
        'center_torso' as CombatLocation,
        buildDefaultCriticalSlotManifest(),
        emptyComponentDamage(),
        seededRoller(sequence),
        /* forceCrits */ 2,
      );
      return { damaged, result, crit };
    };
    const { damaged: s1a, result: r1, crit: crit1 } = run();
    const { damaged: s2a, result: r2, crit: crit2 } = run();

    // Pipeline output is pure given the inputs → deep equal.
    expect(s1a).toEqual(s2a);
    expect(r1).toEqual(r2);

    // Critical hit stream must match byte-for-byte for the same seed.
    expect(crit1.hits.map((h) => h.slot.slotIndex)).toEqual(
      crit2.hits.map((h) => h.slot.slotIndex),
    );
    expect(crit1.events).toEqual(crit2.events);
    expect(crit1.updatedComponentDamage).toEqual(crit2.updatedComponentDamage);
  });
});
