/**
 * A canonical family index that fails to load once, through the real canonical
 * unit service: the search index must not remember that as a finished load.
 */

import { installCatalogJsonReader } from '@/services/units/CanonicalUnitService';
import { customUnitApiService } from '@/services/units/CustomUnitApiService';
import { UnitSearchService } from '@/services/units/UnitSearchService';

describe('UnitSearchService after a failed index load', () => {
  it('fails the first initialize and loads the family on the next', async () => {
    jest.spyOn(customUnitApiService, 'list').mockResolvedValue([]);
    let failures = 1;
    installCatalogJsonReader(async (path) => {
      if (path !== '/data/units/battlemechs/index.json') return { units: [] };
      if (failures-- > 0) throw new Error('HTTP 500');
      return {
        units: [
          {
            id: 'atlas-as7-d',
            chassis: 'Atlas',
            model: 'AS7-D',
            tonnage: 100,
            techBase: 'INNER_SPHERE',
            year: 2755,
            role: 'Juggernaut',
            path: 'atlas.json',
            unitType: 'BattleMech',
          },
        ],
      };
    });
    const search = new UnitSearchService();

    await expect(search.initialize()).rejects.toThrow();
    await search.initialize();

    expect(search.getAllUnits('all').map((unit) => unit.id)).toEqual([
      'atlas-as7-d',
    ]);
  });
});
