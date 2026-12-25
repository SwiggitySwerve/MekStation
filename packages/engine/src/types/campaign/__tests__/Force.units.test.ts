/**
 * Force.test.ts - Comprehensive tests for Force interface and traversal functions
 */

import { ForceRole, FormationLevel } from '../enums';
import { type IForce, getAllUnits } from '../Force';

describe('getAllUnits', () => {
  it('should return empty array for force with no units', () => {
    const company: IForce = {
      id: 'company-1',
      name: '1st Company',
      parentForceId: undefined,
      subForceIds: [],
      unitIds: [],
      forceType: ForceRole.STANDARD,
      formationLevel: FormationLevel.COMPANY,
      commanderId: undefined,
      createdAt: '2026-01-26T10:00:00Z',
      updatedAt: '2026-01-26T10:00:00Z',
    };

    const forceMap = new Map<string, IForce>([[company.id, company]]);
    const units = getAllUnits(company, forceMap);

    expect(units).toEqual([]);
  });

  it('should return units from force only', () => {
    const lance: IForce = {
      id: 'lance-1',
      name: 'Alpha Lance',
      parentForceId: undefined,
      subForceIds: [],
      unitIds: ['unit-1', 'unit-2', 'unit-3', 'unit-4'],
      forceType: ForceRole.STANDARD,
      formationLevel: FormationLevel.LANCE,
      commanderId: undefined,
      createdAt: '2026-01-26T10:00:00Z',
      updatedAt: '2026-01-26T10:00:00Z',
    };

    const forceMap = new Map<string, IForce>([[lance.id, lance]]);
    const units = getAllUnits(lance, forceMap);

    expect(units).toHaveLength(4);
    expect(units).toEqual(['unit-1', 'unit-2', 'unit-3', 'unit-4']);
  });

  it('should handle deep nesting', () => {
    const battalion: IForce = {
      id: 'battalion-1',
      name: '1st Battalion',
      parentForceId: undefined,
      subForceIds: ['company-1'],
      unitIds: ['unit-bn-1'],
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
      unitIds: ['unit-co-1'],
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
      unitIds: ['unit-1', 'unit-2', 'unit-3', 'unit-4'],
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

    const units = getAllUnits(battalion, forceMap);

    expect(units).toHaveLength(6);
    expect(units).toContain('unit-bn-1');
    expect(units).toContain('unit-co-1');
    expect(units).toContain('unit-1');
    expect(units).toContain('unit-4');
  });
});
