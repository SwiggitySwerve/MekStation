import { validateSavedDesignIndex } from '@/services/units/savedDesignIndex';
import { UnitType } from '@/types/unit/BattleMechInterfaces';

const valid = {
  id: 'custom-whm-6r-saved',
  name: 'Warhammer WHM-6R Custom',
  tonnage: 70,
  unitType: UnitType.BATTLEMECH,
};

describe('validateSavedDesignIndex', () => {
  it('maps exact identity and excludes invalid rows without inference', () => {
    const result = validateSavedDesignIndex([
      { ...valid, chassis: 'Ignored' },
      { ...valid, id: '' },
      { ...valid, id: 'nameless', name: '   ' },
      { ...valid, id: 'zero-t', tonnage: 0 },
      { ...valid, id: 'inf-t', tonnage: Number.POSITIVE_INFINITY },
      { ...valid, id: 'str-t', tonnage: '70' },
    ]);
    expect(result.options).toEqual([
      {
        id: valid.id,
        name: valid.name,
        tonnage: 70,
      },
    ]);
    expect(result.options[0]).not.toHaveProperty('currentVersion');
    expect(result.options[0]?.id).not.toContain('Warhammer');
    expect(result.rejected.map((entry) => entry.reason)).toEqual([
      'empty-id',
      'empty-name',
      'invalid-tonnage',
      'invalid-tonnage',
      'invalid-tonnage',
    ]);
  });

  it('lists a saved platoon, which has no tonnage', () => {
    const platoon = {
      ...valid,
      id: 'infantry:custom-platoon',
      tonnage: 0,
      unitType: UnitType.INFANTRY,
    };
    const { options, rejected } = validateSavedDesignIndex([
      platoon,
      { ...valid, tonnage: 0 },
    ]);
    expect(options.map(({ id }) => id)).toEqual([platoon.id]);
    expect(rejected).toEqual([{ reason: 'invalid-tonnage' }]);
  });
});
