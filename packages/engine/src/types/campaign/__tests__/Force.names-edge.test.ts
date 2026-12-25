/**
 * Force.test.ts - Comprehensive tests for Force interface and traversal functions
 */

import { ForceRole, FormationLevel } from '../enums';
import { type IForce, getAllSubForces, getAllUnits } from '../Force';

describe('Edge Cases', () => {
  it('should handle empty force map', () => {
    const lance: IForce = {
      id: 'lance-1',
      name: 'Alpha Lance',
      parentForceId: 'company-1',
      subForceIds: ['lance-2'],
      unitIds: ['unit-1'],
      forceType: ForceRole.STANDARD,
      formationLevel: FormationLevel.LANCE,
      commanderId: undefined,
      createdAt: '2026-01-26T10:00:00Z',
      updatedAt: '2026-01-26T10:00:00Z',
    };

    const forceMap = new Map<string, IForce>();

    expect(getAllSubForces(lance, forceMap)).toEqual([]);
    expect(getAllUnits(lance, forceMap)).toEqual(['unit-1']);
  });

  it('should handle force with empty arrays', () => {
    const force: IForce = {
      id: 'force-1',
      name: 'Empty Force',
      parentForceId: undefined,
      subForceIds: [],
      unitIds: [],
      forceType: ForceRole.STANDARD,
      formationLevel: FormationLevel.LANCE,
      commanderId: undefined,
      createdAt: '2026-01-26T10:00:00Z',
      updatedAt: '2026-01-26T10:00:00Z',
    };

    const forceMap = new Map<string, IForce>([[force.id, force]]);

    expect(getAllSubForces(force, forceMap)).toEqual([]);
    expect(getAllUnits(force, forceMap)).toEqual([]);
  });

  it('should handle large force tree (100+ forces)', () => {
    const forces: IForce[] = [];

    // Create root
    forces.push({
      id: 'root',
      name: 'Root',
      parentForceId: undefined,
      subForceIds: Array.from({ length: 10 }, (_, i) => `level1-${i}`),
      unitIds: [],
      forceType: ForceRole.STANDARD,
      formationLevel: FormationLevel.BATTALION,
      commanderId: undefined,
      createdAt: '2026-01-26T10:00:00Z',
      updatedAt: '2026-01-26T10:00:00Z',
    });

    // Create 10 level-1 forces, each with 10 children
    for (let i = 0; i < 10; i++) {
      forces.push({
        id: `level1-${i}`,
        name: `Level 1 - ${i}`,
        parentForceId: 'root',
        subForceIds: Array.from({ length: 10 }, (_, j) => `level2-${i}-${j}`),
        unitIds: [],
        forceType: ForceRole.STANDARD,
        formationLevel: FormationLevel.COMPANY,
        commanderId: undefined,
        createdAt: '2026-01-26T10:00:00Z',
        updatedAt: '2026-01-26T10:00:00Z',
      });

      // Create 10 level-2 forces for each level-1
      for (let j = 0; j < 10; j++) {
        forces.push({
          id: `level2-${i}-${j}`,
          name: `Level 2 - ${i}-${j}`,
          parentForceId: `level1-${i}`,
          subForceIds: [],
          unitIds: [`unit-${i}-${j}`],
          forceType: ForceRole.STANDARD,
          formationLevel: FormationLevel.LANCE,
          commanderId: undefined,
          createdAt: '2026-01-26T10:00:00Z',
          updatedAt: '2026-01-26T10:00:00Z',
        });
      }
    }

    const forceMap = new Map<string, IForce>(forces.map((f) => [f.id, f]));

    // Test root has 110 descendants (10 level-1 + 100 level-2)
    const subForces = getAllSubForces(forces[0], forceMap);
    expect(subForces).toHaveLength(110);

    // Test root has 100 units
    const units = getAllUnits(forces[0], forceMap);
    expect(units).toHaveLength(100);
  });
});
