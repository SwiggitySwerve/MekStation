/**
 * `createDefaultInvariantRunner` flags stacked units, negative heat and
 * negative armor by invariant name.
 */

import { type IGameState } from '@/types/gameplay';

import { createDefaultInvariantRunner } from '../invariants/createDefaultInvariantRunner';
import {
  createMinimalGameState,
  createMinimalUnit,
} from './invariants.fixtures.test-helpers';

/**
 * A state corrupt in all three checked dimensions:
 *   - unit1 + unit2 stacked on the same hex (position uniqueness)
 *   - unit1 with negative heat (heat non-negative)
 *   - unit2 with negative armor (armor bounds)
 */
function createCorruptState(): IGameState {
  return createMinimalGameState({
    units: {
      unit1: createMinimalUnit('unit1', {
        position: { q: 2, r: 3 },
        heat: -5,
      }),
      unit2: createMinimalUnit('unit2', {
        position: { q: 2, r: 3 },
        armor: { head: -1, centerTorso: 20 },
      }),
    },
  });
}

describe('createDefaultInvariantRunner (audit E-7)', () => {
  it('flags all three corruptions by invariant name', () => {
    const runner = createDefaultInvariantRunner();
    const violations = runner.runAll(createCorruptState());

    const names = violations.map((v) => v.invariant);
    expect(names).toContain('unit_position_uniqueness');
    expect(names).toContain('heat_non_negative');
    expect(names).toContain('armor_bounds');
    expect(violations).toHaveLength(3);
  });

  it('flags negative structure via armor_bounds', () => {
    const runner = createDefaultInvariantRunner();
    const state = createMinimalGameState({
      units: {
        unit1: createMinimalUnit('unit1', {
          structure: { head: -2, centerTorso: 10 },
        }),
      },
    });

    const violations = runner.runAll(state);
    expect(violations).toHaveLength(1);
    expect(violations[0].invariant).toBe('armor_bounds');
    expect(violations[0].severity).toBe('critical');
  });

  it('reports zero violations on a healthy state (no false positives)', () => {
    const runner = createDefaultInvariantRunner();
    const state = createMinimalGameState({
      units: {
        unit1: createMinimalUnit('unit1', { position: { q: 0, r: 0 } }),
        unit2: createMinimalUnit('unit2', { position: { q: 1, r: 0 } }),
      },
    });

    expect(runner.runAll(state)).toHaveLength(0);
  });

  it('every registered invariant is critical-severity when violated', () => {
    const runner = createDefaultInvariantRunner();
    const violations = runner.runAll(createCorruptState());

    expect(violations.length).toBeGreaterThan(0);
    for (const violation of violations) {
      expect(violation.severity).toBe('critical');
    }
  });

  it('returns a fresh instance per call (no shared registration list)', () => {
    expect(createDefaultInvariantRunner()).not.toBe(
      createDefaultInvariantRunner(),
    );
  });
});
