/**
 * `deriveSwarmUnitCounts` follows the real force assignments: the generator
 * retries at `count + 1` when a budget cannot be met at `count`.
 */

import { generateRandomForce } from '@/services/encounter/randomForceGenerator';
import { SeededRandom } from '@/simulation/core/SeededRandom';
import { deriveSwarmUnitCounts } from '@/simulation/runner/swarmUnitCounts';

import { buildPT010Catalog } from './randomForceGenerator.units.test-helpers';

describe('deriveSwarmUnitCounts (audit E-8)', () => {
  it('PT-010 retry path: derived counts follow ACTUAL assignments, not the configured count', () => {
    const configuredCountA = 2;
    const configuredCountB = 3;
    const catalog = buildPT010Catalog();
    const random = new SeededRandom(2026);

    // Side A: tight budget forces the count+1 widening retry (2 → 3).
    const forceA = generateRandomForce({
      bvBudget: 10_000,
      bvTolerance: 0.05,
      count: configuredCountA,
      sideId: 'player',
      random,
      catalog,
    });

    // Side B: relaxed tolerance — no retry, configured count holds.
    const forceB = generateRandomForce({
      bvBudget: 10_000,
      bvTolerance: 0.3,
      count: configuredCountB,
      sideId: 'opfor',
      random,
      catalog,
    });

    // Precondition pin: the retry actually fired for side A.
    expect(forceA.assignments).toHaveLength(configuredCountA + 1);
    expect(forceB.assignments).toHaveLength(configuredCountB);

    const counts = deriveSwarmUnitCounts(forceA, forceB);

    // The E-8 bug shape: the CLI used { player: 2, opponent: 3 } here
    // (configured counts), so the runner fielded 2 player units while
    // participants[] described 3 — a phantom. The derivation MUST track
    // the actual assignments instead.
    expect(counts).toEqual({
      player: configuredCountA + 1,
      opponent: configuredCountB,
    });
  });

  it('keeps bvTotal consistent: force stats sum exactly the units the derived counts field', () => {
    // bvTotal in the swarm manifest is forceA.stats.totalBV +
    // forceB.stats.totalBV. With counts derived from assignments, every
    // BV point in that total corresponds to a fielded unit — assert the
    // stats themselves are computed over assignments (assignedUnits
    // matches assignments.length on the retry path).
    const catalog = buildPT010Catalog();
    const random = new SeededRandom(2026);

    const forceA = generateRandomForce({
      bvBudget: 10_000,
      bvTolerance: 0.05,
      count: 2, // forces the PT-010 retry → 3 assignments
      sideId: 'player',
      random,
      catalog,
    });

    expect(forceA.stats.assignedUnits).toBe(forceA.assignments.length);

    const perUnitBVs = forceA.assignments.map((assignment) => {
      const entry = catalog.find((e) => e.id === assignment.unitId);
      return entry?.bv ?? 0;
    });
    const summed = perUnitBVs.reduce((sum, bv) => sum + bv, 0);
    expect(forceA.stats.totalBV).toBe(summed);
  });
});
