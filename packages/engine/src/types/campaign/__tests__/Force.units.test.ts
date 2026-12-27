/**
 * Force.test.ts - Comprehensive tests for Force interface and traversal functions
 */

import { getAllUnits } from '../Force';
import { force, forceMap } from './Force.test-helpers';

describe('getAllUnits', () => {
  it('should return empty array for force with no units', () => {
    const company = force('company-1');

    expect(getAllUnits(company, forceMap(company))).toEqual([]);
  });

  it('should return units from force only', () => {
    const units = ['unit-1', 'unit-2', 'unit-3', 'unit-4'];
    const lance = force('lance-1', [], units);

    expect(getAllUnits(lance, forceMap(lance))).toEqual(units);
  });

  it('should handle deep nesting', () => {
    const battalion = force('battalion-1', ['company-1'], ['unit-bn-1']);
    const company = force('company-1', ['lance-1'], ['unit-co-1']);
    const lance = force(
      'lance-1',
      [],
      ['unit-1', 'unit-2', 'unit-3', 'unit-4'],
    );

    const units = getAllUnits(battalion, forceMap(battalion, company, lance));

    expect(units).toHaveLength(6);
    expect(units).toContain('unit-bn-1');
    expect(units).toContain('unit-co-1');
    expect(units).toContain('unit-1');
    expect(units).toContain('unit-4');
  });
});
