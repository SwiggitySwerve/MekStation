import {
  CanonicalUnitService,
  getCanonicalUnitService,
} from '@/services/units/CanonicalUnitService';
import { TechBase } from '@/types/enums/TechBase';
import { WeightClass } from '@/types/enums/WeightClass';
import { Era } from '@/types/temporal/Era';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { MIXED_TECH_LABEL } from '@/utils/unit/unitTechLabel';

// The service guards a unit's shape before caching it, so a unit payload needs
// at least these fields; each test overrides only what it cares about.
const catalogUnit = (overrides: Record<string, unknown>): unknown => ({
  id: 'atlas-as7-d',
  chassis: 'Atlas',
  unitType: 'BattleMech',
  tonnage: 50,
  ...overrides,
});

// Mock fetch for client-side
global.fetch = jest.fn();

describe('CanonicalUnitService', () => {
  let service: CanonicalUnitService;

  beforeEach(() => {
    jest.clearAllMocks();
    service = new CanonicalUnitService();
    service.clearCache();
    (global.fetch as jest.Mock).mockClear();
  });

  it('leaves the model blank where the catalog file says "Unknown"', async () => {
    const row = {
      id: 'amarok-unknown',
      chassis: 'Amarok',
      model: 'Unknown',
      tonnage: 100,
      techBase: 'CLAN',
      year: 3149,
      path: 'amarok.json',
    };
    (global.fetch as jest.Mock)
      .mockResolvedValueOnce({ ok: true, json: async () => ({ units: [row] }) })
      .mockResolvedValueOnce({ ok: true, json: async () => catalogUnit(row) });

    expect((await service.getIndex())[0]).toMatchObject({
      name: 'Amarok',
      variant: '',
    });
    expect(await service.getById('amarok-unknown')).toMatchObject({
      chassis: 'Amarok',
      model: '',
    });
  });

  describe('getIndex()', () => {
    it('should load index from JSON', async () => {
      const mockIndex = {
        units: [
          {
            id: 'atlas-as7-d',
            chassis: 'Atlas',
            model: 'AS7-D',
            tonnage: 100,
            techBase: 'INNER_SPHERE',
            year: 2750,
            path: '3-succession-wars/assault/atlas-as7-d.json',
          },
        ],
      };

      (global.fetch as jest.Mock).mockResolvedValueOnce({
        ok: true,
        json: async () => mockIndex,
      });

      const index = await service.getIndex();

      expect(index.length).toBe(1);
      expect(index[0].chassis).toBe('Atlas');
      expect(index[0].variant).toBe('AS7-D');
    });

    it('should cache index after first load', async () => {
      const mockIndex = {
        units: [
          {
            id: 'atlas-as7-d',
            chassis: 'Atlas',
            model: 'AS7-D',
            tonnage: 100,
            techBase: 'INNER_SPHERE',
            year: 2750,
            path: '3-succession-wars/assault/atlas-as7-d.json',
          },
        ],
      };
      (global.fetch as jest.Mock).mockResolvedValue({
        ok: true,
        json: async () => mockIndex,
      });

      await service.getIndex();
      await service.getIndex();

      expect(global.fetch).toHaveBeenCalledTimes(1);
    });

    it('should handle fetch errors', async () => {
      (global.fetch as jest.Mock).mockRejectedValue(new Error('Network error'));

      const index = await service.getIndex();

      expect(index).toEqual([]);
    });

    it('should retry after an initial index fetch failure instead of caching an empty result', async () => {
      const mockIndex = {
        units: [
          {
            id: 'locust-lct-1v',
            chassis: 'Locust',
            model: 'LCT-1V',
            tonnage: 20,
            techBase: 'INNER_SPHERE',
            year: 2470,
            path: '3-succession-wars/light/locust-lct-1v.json',
          },
        ],
      };

      // The dropped request and the one repeat of it.
      (global.fetch as jest.Mock)
        .mockRejectedValueOnce(new Error('Network error'))
        .mockRejectedValueOnce(new Error('Network error'))
        .mockResolvedValueOnce({
          ok: true,
          json: async () => mockIndex,
        });

      await expect(service.getIndex()).resolves.toEqual([]);

      const retriedIndex = await service.getIndex();

      expect(global.fetch).toHaveBeenCalledTimes(3);
      expect(retriedIndex).toHaveLength(1);
      expect(retriedIndex[0]).toMatchObject({
        id: 'locust-lct-1v',
        name: 'Locust LCT-1V',
      });
    });

    it('should handle 404 errors', async () => {
      (global.fetch as jest.Mock).mockResolvedValue({
        ok: false,
        status: 404,
      });

      const index = await service.getIndex();

      expect(index).toEqual([]);
    });

    it('should map tech base correctly', async () => {
      const mockIndex = {
        units: [
          {
            id: 'test-clan',
            chassis: 'Test',
            model: 'Clan',
            tonnage: 50,
            techBase: 'CLAN',
            year: 3050,
            path: '4-clan-invasion/medium/test-clan.json',
          },
        ],
      };

      (global.fetch as jest.Mock).mockResolvedValueOnce({
        ok: true,
        json: async () => mockIndex,
      });

      const index = await service.getIndex();

      expect(index[0].techBase).toBe(TechBase.CLAN);
    });

    it('should determine weight class from tonnage', async () => {
      const mockIndex = {
        units: [
          {
            id: 'light',
            chassis: 'Light',
            model: 'Mech',
            tonnage: 30,
            techBase: 'INNER_SPHERE',
            year: 2750,
            path: 'test.json',
          },
          {
            id: 'medium',
            chassis: 'Medium',
            model: 'Mech',
            tonnage: 50,
            techBase: 'INNER_SPHERE',
            year: 2750,
            path: 'test.json',
          },
          {
            id: 'heavy',
            chassis: 'Heavy',
            model: 'Mech',
            tonnage: 70,
            techBase: 'INNER_SPHERE',
            year: 2750,
            path: 'test.json',
          },
          {
            id: 'assault',
            chassis: 'Assault',
            model: 'Mech',
            tonnage: 100,
            techBase: 'INNER_SPHERE',
            year: 2750,
            path: 'test.json',
          },
        ],
      };

      (global.fetch as jest.Mock).mockResolvedValueOnce({
        ok: true,
        json: async () => mockIndex,
      });

      const index = await service.getIndex();

      expect(index.find((u) => u.id === 'light')?.weightClass).toBe(
        WeightClass.LIGHT,
      );
      expect(index.find((u) => u.id === 'medium')?.weightClass).toBe(
        WeightClass.MEDIUM,
      );
      expect(index.find((u) => u.id === 'heavy')?.weightClass).toBe(
        WeightClass.HEAVY,
      );
      expect(index.find((u) => u.id === 'assault')?.weightClass).toBe(
        WeightClass.ASSAULT,
      );
    });

    it('should map era from year regardless of file path', async () => {
      const eraCases = [
        ['1-age-of-war/test.json', 3069, Era.JIHAD],
        ['2-star-league/test.json', 3081, Era.EARLY_REPUBLIC],
        ['3-succession-wars/test.json', 2750, Era.STAR_LEAGUE],
        ['4-clan-invasion/test.json', 3101, Era.LATE_REPUBLIC],
        ['5-civil-war/test.json', 3131, Era.DARK_AGE],
        ['6-dark-age/test.json', 3151, Era.IL_CLAN],
        ['7-ilclan/test.json', 3025, Era.RENAISSANCE],
      ] as const;
      const mockIndex = {
        units: eraCases.map(([path, year], index) => ({
          id: `test-${index}`,
          chassis: 'Test',
          model: `Mech-${index}`,
          tonnage: 50,
          techBase: 'INNER_SPHERE',
          year,
          path,
        })),
      };

      (global.fetch as jest.Mock).mockResolvedValueOnce({
        ok: true,
        json: async () => mockIndex,
      });

      const index = await service.getIndex();

      expect(index.map((entry) => entry.era)).toEqual(
        eraCases.map(([, , era]) => era),
      );
    });

    it('should default mixed tech base to Inner Sphere', async () => {
      const mockIndex = {
        units: [
          {
            id: 'mixed',
            chassis: 'Mixed',
            model: 'MX-1',
            tonnage: 55,
            techBase: 'MIXED',
            year: 3070,
            path: '6-dark-age/mixed.json',
          },
        ],
      };

      (global.fetch as jest.Mock).mockResolvedValueOnce({
        ok: true,
        json: async () => mockIndex,
      });

      const index = await service.getIndex();

      expect(index[0].techBase).toBe(TechBase.INNER_SPHERE);
    });

    it('should use the year when the folder is unknown', async () => {
      const mockIndex = {
        units: [
          {
            id: 'unknown-era',
            chassis: 'Unknown',
            model: 'UE-1',
            tonnage: 40,
            techBase: 'INNER_SPHERE',
            year: 3025,
            path: 'unknown/path.json',
          },
        ],
      };

      (global.fetch as jest.Mock).mockResolvedValueOnce({
        ok: true,
        json: async () => mockIndex,
      });

      const index = await service.getIndex();

      expect(index[0].era).toBe(Era.RENAISSANCE);
    });
  });

  describe('getById()', () => {
    it('should return unit when found', async () => {
      const mockIndex = {
        units: [
          {
            id: 'atlas-as7-d',
            chassis: 'Atlas',
            model: 'AS7-D',
            tonnage: 100,
            techBase: 'INNER_SPHERE',
            year: 2750,
            path: 'test/atlas-as7-d.json',
          },
        ],
      };

      const mockUnit = catalogUnit({ id: 'atlas-as7-d' });

      (global.fetch as jest.Mock)
        .mockResolvedValueOnce({
          ok: true,
          json: async () => mockIndex,
        })
        .mockResolvedValueOnce({
          ok: true,
          json: async () => mockUnit,
        });

      const unit = await service.getById('atlas-as7-d');

      expect(unit).toBeDefined();
      expect(unit?.chassis).toBe('Atlas');
    });

    it('should return null when unit not found', async () => {
      const mockIndex = { units: [] };
      (global.fetch as jest.Mock).mockResolvedValue({
        ok: true,
        json: async () => mockIndex,
      });

      const unit = await service.getById('non-existent');

      expect(unit).toBeNull();
    });

    it('should cache unit after loading', async () => {
      const mockIndex = {
        units: [
          {
            id: 'test-unit',
            chassis: 'Test',
            model: 'Mech',
            tonnage: 50,
            techBase: 'INNER_SPHERE',
            year: 2750,
            path: 'test/test-unit.json',
          },
        ],
      };

      const mockUnit = catalogUnit({ id: 'test-unit', chassis: 'Test' });

      (global.fetch as jest.Mock)
        .mockResolvedValueOnce({
          ok: true,
          json: async () => mockIndex,
        })
        .mockResolvedValueOnce({
          ok: true,
          json: async () => mockUnit,
        });

      await service.getById('test-unit');
      const firstCallCount = (global.fetch as jest.Mock).mock.calls.length;
      await service.getById('test-unit');
      const secondCallCount = (global.fetch as jest.Mock).mock.calls.length;

      // Unit should be cached, so second call shouldn't fetch unit again
      expect(secondCallCount).toBe(firstCallCount);
    });

    it('should return null when unit fetch fails', async () => {
      const mockIndex = {
        units: [
          {
            id: 'failing',
            chassis: 'Fail',
            model: 'F-1',
            tonnage: 50,
            techBase: 'INNER_SPHERE',
            year: 2750,
            path: 'test/fail.json',
          },
        ],
      };

      (global.fetch as jest.Mock)
        .mockResolvedValueOnce({
          ok: true,
          json: async () => mockIndex,
        })
        .mockResolvedValueOnce({
          ok: false,
        });

      const unit = await service.getById('failing');

      expect(unit).toBeNull();
    });
  });

  describe('getByIds()', () => {
    it('should load multiple units', async () => {
      const mockIndex = {
        units: [
          {
            id: 'unit-1',
            chassis: 'Unit1',
            model: 'Mech',
            tonnage: 50,
            techBase: 'INNER_SPHERE',
            year: 2750,
            path: 'test/unit-1.json',
          },
          {
            id: 'unit-2',
            chassis: 'Unit2',
            model: 'Mech',
            tonnage: 50,
            techBase: 'INNER_SPHERE',
            year: 2750,
            path: 'test/unit-2.json',
          },
        ],
      };

      // Pre-load the index first to avoid race conditions with parallel getById calls
      (global.fetch as jest.Mock).mockResolvedValueOnce({
        ok: true,
        json: async () => mockIndex,
      });
      await service.getIndex();

      // Now set up mocks for individual unit fetches
      (global.fetch as jest.Mock)
        .mockResolvedValueOnce({
          ok: true,
          json: async () => catalogUnit({ id: 'unit-1', chassis: 'Unit1' }),
        })
        .mockResolvedValueOnce({
          ok: true,
          json: async () => catalogUnit({ id: 'unit-2', chassis: 'Unit2' }),
        });

      const units = await service.getByIds(['unit-1', 'unit-2']);

      expect(units.length).toBe(2);
      expect(units[0].chassis).toBe('Unit1');
      expect(units[1].chassis).toBe('Unit2');
    });

    it('should filter out null results', async () => {
      const mockIndex = {
        units: [
          {
            id: 'unit-1',
            chassis: 'Unit1',
            model: 'Mech',
            tonnage: 50,
            techBase: 'INNER_SPHERE',
            year: 2750,
            path: 'test/unit-1.json',
          },
        ],
      };

      // Pre-load the index first to avoid race conditions
      (global.fetch as jest.Mock).mockResolvedValueOnce({
        ok: true,
        json: async () => mockIndex,
      });
      await service.getIndex();

      // Now set up mocks for individual unit fetches
      (global.fetch as jest.Mock).mockResolvedValueOnce({
        ok: true,
        json: async () => catalogUnit({ id: 'unit-1', chassis: 'Unit1' }),
      });

      // 'non-existent' will return null because it's not in the index
      const units = await service.getByIds(['unit-1', 'non-existent']);

      expect(units.length).toBe(1);
      expect(units[0].chassis).toBe('Unit1');
    });
  });

  describe('query()', () => {
    beforeEach(async () => {
      const mockIndex = {
        units: [
          {
            id: 'atlas-is',
            chassis: 'Atlas',
            model: 'AS7-D',
            tonnage: 100,
            techBase: 'INNER_SPHERE',
            year: 2750,
            path: '3-succession-wars/assault/atlas.json',
          },
          {
            id: 'timber-wolf',
            chassis: 'Timber Wolf',
            model: 'Prime',
            tonnage: 75,
            techBase: 'CLAN',
            year: 3050,
            path: '4-clan-invasion/heavy/timber-wolf.json',
          },
          {
            id: 'locust',
            chassis: 'Locust',
            model: 'LCT-1V',
            tonnage: 20,
            techBase: 'INNER_SPHERE',
            year: 2470,
            path: '3-succession-wars/light/locust.json',
          },
        ],
      };

      (global.fetch as jest.Mock).mockResolvedValue({
        ok: true,
        json: async () => mockIndex,
      });
    });

    it('should filter by tech base', async () => {
      const results = await service.query({ techBase: TechBase.CLAN });

      expect(results.length).toBe(1);
      expect(results[0].techBase).toBe(TechBase.CLAN);
    });

    it('counts a mixed design as Mixed, not as its chassis side', async () => {
      (global.fetch as jest.Mock).mockResolvedValue({
        ok: true,
        json: async () => ({
          units: [
            ['pure', 'INNER_SPHERE'],
            ['mixed', 'MIXED'],
          ].map(([id, techBase]) => ({
            id,
            chassis: id,
            model: 'X',
            tonnage: 50,
            techBase,
            year: 3050,
            path: `${id}.json`,
          })),
        }),
      });

      const pure = await service.query({ techBase: TechBase.INNER_SPHERE });
      const mixed = await service.query({ techBase: MIXED_TECH_LABEL });

      expect(pure.map((unit) => unit.id)).toEqual(['pure']);
      expect(mixed.map((unit) => unit.id)).toEqual(['mixed']);
    });

    it('should filter by era', async () => {
      const results = await service.query({ era: Era.CLAN_INVASION });

      expect(results.length).toBe(1);
      expect(results[0].era).toBe(Era.CLAN_INVASION);
    });

    it('should filter by weight class', async () => {
      const results = await service.query({ weightClass: WeightClass.ASSAULT });

      expect(results.length).toBe(1);
      expect(results[0].weightClass).toBe(WeightClass.ASSAULT);
    });

    it('should filter by min tonnage', async () => {
      const results = await service.query({ minTonnage: 75 });

      expect(results.length).toBe(2);
      expect(results.every((u) => u.tonnage >= 75)).toBe(true);
    });

    it('should filter by max tonnage', async () => {
      const results = await service.query({ maxTonnage: 50 });

      expect(results.length).toBe(1);
      expect(results[0].tonnage).toBeLessThanOrEqual(50);
    });

    it('should combine multiple filters', async () => {
      const results = await service.query({
        techBase: TechBase.INNER_SPHERE,
        minTonnage: 50,
        maxTonnage: 100,
      });

      expect(results.length).toBe(1);
      expect(results[0].chassis).toBe('Atlas');
    });

    it('should return all units when no filters', async () => {
      const results = await service.query({});

      expect(results.length).toBe(3);
    });

    it('should filter by unit type with no matches', async () => {
      const results = await service.query({ unitType: UnitType.VEHICLE });

      expect(results.length).toBe(0);
    });
  });

  describe('clearCache()', () => {
    it('should clear index cache', async () => {
      const mockIndex = {
        units: [
          {
            id: 'atlas-as7-d',
            chassis: 'Atlas',
            model: 'AS7-D',
            tonnage: 100,
            techBase: 'INNER_SPHERE',
            year: 2750,
            path: '3-succession-wars/assault/atlas-as7-d.json',
          },
        ],
      };
      (global.fetch as jest.Mock).mockResolvedValue({
        ok: true,
        json: async () => mockIndex,
      });

      await service.getIndex();
      service.clearCache();
      await service.getIndex();

      expect(global.fetch).toHaveBeenCalledTimes(2);
    });

    it('should clear unit cache', async () => {
      const mockIndex = {
        units: [
          {
            id: 'test-unit',
            chassis: 'Test',
            model: 'Mech',
            tonnage: 50,
            techBase: 'INNER_SPHERE',
            year: 2750,
            path: 'test/test-unit.json',
          },
        ],
      };

      (global.fetch as jest.Mock)
        .mockResolvedValueOnce({
          ok: true,
          json: async () => mockIndex,
        })
        .mockResolvedValueOnce({
          ok: true,
          json: async () => catalogUnit({ id: 'test-unit', chassis: 'Test' }),
        });

      await service.getById('test-unit');
      const beforeClear = (global.fetch as jest.Mock).mock.calls.length;
      service.clearCache();
      await service.getById('test-unit');
      const afterClear = (global.fetch as jest.Mock).mock.calls.length;

      // After clear, should fetch again
      expect(afterClear).toBeGreaterThan(beforeClear);
    });
  });

  describe('singleton instance', () => {
    it('should export singleton instance', () => {
      expect(getCanonicalUnitService()).toBeInstanceOf(CanonicalUnitService);
    });
  });
});
