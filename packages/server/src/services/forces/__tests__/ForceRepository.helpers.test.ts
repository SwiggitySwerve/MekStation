import { ForcePosition, type IAssignment } from '@/types/force';

const mockCustomUnitGet = jest.fn();
const mockCalculateBV = jest.fn();

jest.mock('@/services/persistence/SQLiteService', () => ({
  getSQLiteService: () => ({
    getDatabase: () => ({
      prepare: () => ({
        all: (ids: string) =>
          (JSON.parse(ids) as string[]).flatMap((id) => {
            const row = mockCustomUnitGet(id);
            return row ? [{ id, ...row }] : [];
          }),
      }),
    }),
  }),
}));

jest.mock('@/utils/construction/bvAdapter', () => ({
  calculateUnitBV: (...args: unknown[]) => mockCalculateBV(...args),
}));

import {
  calculateStats,
  calculateUnitStats,
} from '@/services/forces/ForceRepository.helpers';

import { resolveNodeCanonicalUnitStats } from '../ForceRepository.helpers.server';

function assignment(unitId: string | null, slot: number): IAssignment {
  return {
    id: `assignment-${slot}`,
    pilotId: slot === 1 ? 'pilot-1' : null,
    unitId,
    position: ForcePosition.Member,
    slot,
  };
}

describe('ForceRepository.helpers unit stat resolution', () => {
  beforeEach(() => {
    mockCustomUnitGet.mockReset();
    mockCalculateBV.mockReset();
  });

  it('marks unresolved canonical references incomplete without an injected resolver', () => {
    mockCustomUnitGet.mockReturnValue(undefined);

    const stats = calculateStats([assignment('atlas-as7-d', 1)]);

    expect(stats.totalBV).toBe(0);
    expect(stats.totalTonnage).toBe(0);
    expect(stats.assignedUnits).toBe(1);
    expect(stats.complete).toBe(false);
    expect(stats.missingUnits).toEqual([
      { family: 'battlemechs', id: 'atlas-as7-d' },
    ]);
    expect(calculateUnitStats('atlas-as7-d')).toEqual({
      missingUnit: { family: 'battlemechs', id: 'atlas-as7-d' },
    });
  });

  it('surfaces saved-unit BV failures instead of substituting zero', () => {
    mockCustomUnitGet.mockReturnValue({ data: '{}', tonnage: 55 });
    mockCalculateBV.mockImplementation(() => {
      throw new Error('Missing BV fact: movement');
    });
    expect(() => calculateUnitStats('broken-design')).toThrow(
      /broken-design.*movement/,
    );
  });

  it('surfaces canonical calculation failures', () => {
    mockCustomUnitGet.mockReturnValue(undefined);
    expect(() =>
      calculateUnitStats('broken-catalog', {
        canonicalUnitStatsResolver: () => {
          throw new Error('Missing BV fact: armor');
        },
      }),
    ).toThrow(/armor/);
  });

  it('uses the injected resolver for canonical unit refs and counts the slots', () => {
    mockCustomUnitGet.mockReturnValue(undefined);

    const stats = calculateStats(
      [assignment('atlas-as7-d', 1), assignment(null, 2)],
      {
        canonicalUnitStatsResolver: () => ({ bv: 1_897, tonnage: 100 }),
      },
    );

    expect(stats.totalBV).toBe(1_897);
    expect(stats.totalTonnage).toBe(100);
    expect(stats.assignedPilots).toBe(1);
    expect(stats.assignedUnits).toBe(1);
    expect(stats.emptySlots).toBe(1);
    expect(mockCalculateBV).not.toHaveBeenCalled();
  });

  it('resolves the starter roster from its four live canonical definitions', () => {
    mockCustomUnitGet.mockReturnValue(undefined);
    const live = jest.requireActual<
      typeof import('@/utils/construction/bvAdapter')
    >('@/utils/construction/bvAdapter');
    mockCalculateBV.mockImplementation(live.calculateUnitBV);

    const stats = calculateStats(
      [
        assignment('locust-lct-1v', 1),
        assignment('hunchback-hbk-4g', 2),
        assignment('marauder-mad-3r', 3),
        assignment('atlas-as7-d', 4),
      ],
      { canonicalUnitStatsResolver: resolveNodeCanonicalUnitStats },
    );

    expect(stats.complete).toBe(true);
    expect(stats.totalBV).toBe(4733);
    expect(stats.totalTonnage).toBe(245);
    expect(mockCalculateBV.mock.results.map(({ value }) => value)).toEqual([
      432, 1041, 1363, 1897,
    ]);
  });

  it('preserves legitimate zero BV while rejecting unavailable non-finite or negative BV', () => {
    mockCustomUnitGet.mockReturnValue({
      data: JSON.stringify({
        family: 'vehicles',
        unitType: 'Support Vehicle',
        tonnage: 20,
      }),
      tonnage: 20,
      unit_type: 'Support Vehicle',
    });
    mockCalculateBV.mockReturnValueOnce(0);

    const zeroSaved = calculateStats([
      assignment('vehicles:custom-trailer', 1),
    ]);
    expect(zeroSaved).toMatchObject({
      complete: true,
      missingUnits: [],
      totalBV: 0,
      totalTonnage: 20,
      assignedUnits: 1,
    });

    mockCalculateBV.mockReturnValueOnce(Number.NaN);
    expect(() => calculateUnitStats('vehicles:custom-trailer')).toThrow(
      /Unavailable BV/i,
    );

    mockCalculateBV.mockReturnValueOnce(-1);
    expect(() => calculateUnitStats('vehicles:custom-trailer')).toThrow(
      /Unavailable BV/i,
    );

    mockCustomUnitGet.mockReturnValue(undefined);
    const zeroCanonical = calculateStats(
      [assignment('vehicles:trailer-1', 1)],
      {
        canonicalUnitStatsResolver: () => ({ bv: 0, tonnage: 15 }),
      },
    );
    expect(zeroCanonical).toMatchObject({
      complete: true,
      missingUnits: [],
      totalBV: 0,
      totalTonnage: 15,
    });

    expect(() =>
      calculateStats([assignment('vehicles:broken-canonical', 1)], {
        canonicalUnitStatsResolver: () => ({ bv: Number.NaN, tonnage: 15 }),
      }),
    ).toThrow(/Unavailable BV/i);
  });
});
