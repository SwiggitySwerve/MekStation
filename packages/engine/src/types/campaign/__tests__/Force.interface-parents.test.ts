/**
 * Force.test.ts - Comprehensive tests for Force interface and traversal functions
 */

import { ForceRole, FormationLevel } from '../enums';
import { type IForce, getAllParents } from '../Force';

describe('getAllParents', () => {
  it('should return empty array for root force', () => {
    const battalion: IForce = {
      id: 'battalion-1',
      name: '1st Battalion',
      parentForceId: undefined,
      subForceIds: [],
      unitIds: [],
      forceType: ForceRole.STANDARD,
      formationLevel: FormationLevel.BATTALION,
      commanderId: undefined,
      createdAt: '2026-01-26T10:00:00Z',
      updatedAt: '2026-01-26T10:00:00Z',
    };

    const forceMap = new Map<string, IForce>([[battalion.id, battalion]]);
    const parents = getAllParents(battalion, forceMap);

    expect(parents).toEqual([]);
  });

  it('should return immediate parent for force with one parent', () => {
    const battalion: IForce = {
      id: 'battalion-1',
      name: '1st Battalion',
      parentForceId: undefined,
      subForceIds: ['company-1'],
      unitIds: [],
      forceType: ForceRole.STANDARD,
      formationLevel: FormationLevel.BATTALION,
      commanderId: undefined,
      createdAt: '2026-01-26T10:00:00Z',
      updatedAt: '2026-01-26T10:00:00Z',
    };

    const company: IForce = {
      id: 'company-1',
      name: '1st Company',
      parentForceId: 'battalion-1',
      subForceIds: [],
      unitIds: [],
      forceType: ForceRole.STANDARD,
      formationLevel: FormationLevel.COMPANY,
      commanderId: undefined,
      createdAt: '2026-01-26T10:00:00Z',
      updatedAt: '2026-01-26T10:00:00Z',
    };

    const forceMap = new Map<string, IForce>([
      [battalion.id, battalion],
      [company.id, company],
    ]);

    const parents = getAllParents(company, forceMap);

    expect(parents).toHaveLength(1);
    expect(parents[0]).toEqual(battalion);
  });

  it('should return all parents in order (immediate → root)', () => {
    const battalion: IForce = {
      id: 'battalion-1',
      name: '1st Battalion',
      parentForceId: undefined,
      subForceIds: ['company-1'],
      unitIds: [],
      forceType: ForceRole.STANDARD,
      formationLevel: FormationLevel.BATTALION,
      commanderId: undefined,
      createdAt: '2026-01-26T10:00:00Z',
      updatedAt: '2026-01-26T10:00:00Z',
    };

    const company: IForce = {
      id: 'company-1',
      name: '1st Company',
      parentForceId: 'battalion-1',
      subForceIds: ['lance-1'],
      unitIds: [],
      forceType: ForceRole.STANDARD,
      formationLevel: FormationLevel.COMPANY,
      commanderId: undefined,
      createdAt: '2026-01-26T10:00:00Z',
      updatedAt: '2026-01-26T10:00:00Z',
    };

    const lance: IForce = {
      id: 'lance-1',
      name: 'Alpha Lance',
      parentForceId: 'company-1',
      subForceIds: [],
      unitIds: [],
      forceType: ForceRole.STANDARD,
      formationLevel: FormationLevel.LANCE,
      commanderId: undefined,
      createdAt: '2026-01-26T10:00:00Z',
      updatedAt: '2026-01-26T10:00:00Z',
    };

    const forceMap = new Map<string, IForce>([
      [battalion.id, battalion],
      [company.id, company],
      [lance.id, lance],
    ]);

    const parents = getAllParents(lance, forceMap);

    expect(parents).toHaveLength(2);
    expect(parents[0]).toEqual(company);
    expect(parents[1]).toEqual(battalion);
  });

  it('should handle missing parent gracefully', () => {
    const lance: IForce = {
      id: 'lance-1',
      name: 'Alpha Lance',
      parentForceId: 'company-1', // Parent not in map
      subForceIds: [],
      unitIds: [],
      forceType: ForceRole.STANDARD,
      formationLevel: FormationLevel.LANCE,
      commanderId: undefined,
      createdAt: '2026-01-26T10:00:00Z',
      updatedAt: '2026-01-26T10:00:00Z',
    };

    const forceMap = new Map<string, IForce>([[lance.id, lance]]);
    const parents = getAllParents(lance, forceMap);

    expect(parents).toEqual([]);
  });

  it('should prevent infinite loops with circular references', () => {
    const force1: IForce = {
      id: 'force-1',
      name: 'Force 1',
      parentForceId: 'force-2',
      subForceIds: [],
      unitIds: [],
      forceType: ForceRole.STANDARD,
      formationLevel: FormationLevel.LANCE,
      commanderId: undefined,
      createdAt: '2026-01-26T10:00:00Z',
      updatedAt: '2026-01-26T10:00:00Z',
    };

    const force2: IForce = {
      id: 'force-2',
      name: 'Force 2',
      parentForceId: 'force-1', // Circular reference
      subForceIds: [],
      unitIds: [],
      forceType: ForceRole.STANDARD,
      formationLevel: FormationLevel.LANCE,
      commanderId: undefined,
      createdAt: '2026-01-26T10:00:00Z',
      updatedAt: '2026-01-26T10:00:00Z',
    };

    const forceMap = new Map<string, IForce>([
      [force1.id, force1],
      [force2.id, force2],
    ]);

    const parents = getAllParents(force1, forceMap);

    // Should stop at circular reference
    expect(parents).toHaveLength(1);
    expect(parents[0]).toEqual(force2);
  });

  it('should handle deep nesting (5+ levels)', () => {
    const forces: IForce[] = [];
    for (let i = 0; i < 6; i++) {
      forces.push({
        id: `force-${i}`,
        name: `Force ${i}`,
        parentForceId: i > 0 ? `force-${i - 1}` : undefined,
        subForceIds: i < 5 ? [`force-${i + 1}`] : [],
        unitIds: [],
        forceType: ForceRole.STANDARD,
        formationLevel: FormationLevel.LANCE,
        commanderId: undefined,
        createdAt: '2026-01-26T10:00:00Z',
        updatedAt: '2026-01-26T10:00:00Z',
      });
    }

    const forceMap = new Map<string, IForce>(forces.map((f) => [f.id, f]));
    const parents = getAllParents(forces[5], forceMap);

    expect(parents).toHaveLength(5);
    expect(parents[0].id).toBe('force-4');
    expect(parents[4].id).toBe('force-0');
  });
});
