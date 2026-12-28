/**
 * Force.test.ts - Comprehensive tests for Force interface and traversal functions
 */

import { getAllSubForces } from '../Force';
import { force, forceMap } from './Force.test-helpers';

describe('getAllSubForces', () => {
  it('should return empty array for force with no children', () => {
    const lance = force('lance-1');

    expect(getAllSubForces(lance, forceMap(lance))).toEqual([]);
  });

  it('should return immediate children for force with one level', () => {
    const company = force('company-1', ['lance-1', 'lance-2', 'lance-3']);
    const lances = [force('lance-1'), force('lance-2'), force('lance-3')];

    const subForces = getAllSubForces(company, forceMap(company, ...lances));

    expect(subForces).toEqual(lances);
  });

  it('should return all descendants recursively', () => {
    const battalion = force('battalion-1', ['company-1']);
    const company = force('company-1', ['lance-1', 'lance-2']);
    const lance1 = force('lance-1');
    const lance2 = force('lance-2');

    const subForces = getAllSubForces(
      battalion,
      forceMap(battalion, company, lance1, lance2),
    );

    expect(subForces).toEqual([company, lance1, lance2]);
  });

  it('should handle missing sub-force gracefully', () => {
    const company = force('company-1', ['lance-1', 'lance-2']); // lance-2 not in map
    const lance1 = force('lance-1');

    const subForces = getAllSubForces(company, forceMap(company, lance1));

    expect(subForces).toEqual([lance1]);
  });

  it('should prevent infinite loops with circular references', () => {
    const force1 = force('force-1', ['force-2']);
    const force2 = force('force-2', ['force-1']); // Circular reference

    const subForces = getAllSubForces(force1, forceMap(force1, force2));

    // Should stop at circular reference
    expect(subForces).toEqual([force2]);
  });

  it('should handle deep nesting (5+ levels)', () => {
    const forces = [0, 1, 2, 3, 4, 5].map((i) =>
      force(`force-${i}`, i < 5 ? [`force-${i + 1}`] : []),
    );

    const subForces = getAllSubForces(forces[0], forceMap(...forces));

    expect(subForces).toHaveLength(5);
    expect(subForces[0].id).toBe('force-1');
    expect(subForces[4].id).toBe('force-5');
  });
});
