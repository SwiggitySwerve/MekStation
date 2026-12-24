import { getCanonicalUnitService } from '@/services/units/CanonicalUnitService';
import { customUnitApiService } from '@/services/units/CustomUnitApiService';
import { UnitSearchService } from '@/services/units/UnitSearchService';
import { TechBase } from '@/types/enums/TechBase';
import { WeightClass } from '@/types/enums/WeightClass';

// Mock services
jest.mock('@/services/units/CanonicalUnitService', () => {
  const _mock_canonicalUnitService = {
    getIndex: jest.fn(),
  };
  return {
    getCanonicalUnitService: () => _mock_canonicalUnitService,
  };
});

jest.mock('@/services/units/CustomUnitApiService', () => ({
  customUnitApiService: {
    list: jest.fn(),
  },
}));

describe('UnitSearchService', () => {
  let service: UnitSearchService;

  const mockCanonicalUnit = {
    id: 'atlas-as7-d',
    chassis: 'Atlas',
    variant: 'AS7-D',
    tonnage: 100,
    techBase: TechBase.INNER_SPHERE,
    era: 'AGE_OF_WAR',
    weightClass: WeightClass.ASSAULT,
    unitType: 'BattleMech',
    name: 'Atlas AS7-D',
    filePath: '/data/units/atlas-as7-d.json',
  };

  const mockCustomUnit = {
    id: 'custom-1',
    chassis: 'Custom',
    variant: 'C-1',
    tonnage: 50,
    techBase: TechBase.CLAN,
    era: 'CLAN_INVASION',
    weightClass: WeightClass.MEDIUM,
    unitType: 'BattleMech',
  };

  beforeEach(() => {
    jest.clearAllMocks();
    service = new UnitSearchService();

    (getCanonicalUnitService().getIndex as jest.Mock).mockResolvedValue([
      mockCanonicalUnit,
    ]);
    (customUnitApiService.list as jest.Mock).mockResolvedValue([
      mockCustomUnit,
    ]);
  });

  describe('initialize()', () => {
    it('should load canonical units', async () => {
      await service.initialize();

      expect(getCanonicalUnitService().getIndex).toHaveBeenCalled();
    });

    it('should load custom units', async () => {
      await service.initialize();

      expect(customUnitApiService.list).toHaveBeenCalled();
    });

    it('should not reinitialize if already initialized', async () => {
      await service.initialize();
      await service.initialize();

      expect(getCanonicalUnitService().getIndex).toHaveBeenCalledTimes(1);
      expect(customUnitApiService.list).toHaveBeenCalledTimes(1);
    });

    it('should share a single in-flight init across concurrent callers', async () => {
      // ForceDetailPage's mount effect can run twice concurrently (React
      // StrictMode dev double-effect).
      await Promise.all([service.initialize(), service.initialize()]);

      expect(getCanonicalUnitService().getIndex).toHaveBeenCalledTimes(1);
      expect(customUnitApiService.list).toHaveBeenCalledTimes(1);
      expect(service.getAllUnits()).toHaveLength(2);
    });
  });

  describe('merged lookup accessors', () => {
    it('returns no entries before initialization completes', () => {
      expect(service.getAllUnits()).toEqual([]);
      expect(service.getUnitById('atlas-as7-d')).toBeUndefined();
    });

    it('does not expose the partial canonical map while custom units load', async () => {
      let resolveCustomUnits:
        | ((units: (typeof mockCustomUnit)[]) => void)
        | undefined;
      (customUnitApiService.list as jest.Mock).mockImplementation(
        () =>
          new Promise<(typeof mockCustomUnit)[]>((resolve) => {
            resolveCustomUnits = resolve;
          }),
      );

      const initialization = service.initialize();
      await Promise.resolve();
      await Promise.resolve();

      expect(customUnitApiService.list).toHaveBeenCalled();
      expect(service.getAllUnits()).toEqual([]);
      expect(service.getUnitById('atlas-as7-d')).toBeUndefined();

      resolveCustomUnits?.([mockCustomUnit]);
      await initialization;

      expect(service.getAllUnits()).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ id: 'atlas-as7-d' }),
          expect.objectContaining({
            id: 'custom-1',
            name: 'Custom C-1',
          }),
        ]),
      );
      expect(service.getUnitById('custom-1')).toEqual(
        expect.objectContaining({ name: 'Custom C-1' }),
      );
      expect(service.getUnitById('missing')).toBeUndefined();
    });
  });

  describe('addToIndex()', () => {
    beforeEach(async () => {
      await service.initialize();
    });

    it('should add a unit', () => {
      // @ts-expect-error - Partial mock of IUnitIndexEntry for testing
      service.addToIndex({ ...mockCanonicalUnit, id: 'atlas-as7-k' });

      expect(service.getUnitById('atlas-as7-k')).toMatchObject({
        id: 'atlas-as7-k',
      });
      expect(service.getAllUnits()).toHaveLength(3);
    });

    it('should replace the entry with the same id', () => {
      // @ts-expect-error - Partial mock of IUnitIndexEntry for testing
      service.addToIndex({ ...mockCanonicalUnit, name: 'Updated Atlas' });

      expect(service.getUnitById('atlas-as7-d')?.name).toBe('Updated Atlas');
      expect(service.getAllUnits()).toHaveLength(2);
    });

    it('should be a no-op when index is uninitialized', () => {
      const fresh = new UnitSearchService();
      // @ts-expect-error - Partial mock of IUnitIndexEntry for testing
      expect(() => fresh.addToIndex(mockCanonicalUnit)).not.toThrow();
    });
  });

  describe('removeFromIndex()', () => {
    beforeEach(async () => {
      await service.initialize();
    });

    it('should remove the unit', () => {
      service.removeFromIndex('atlas-as7-d');

      expect(service.getUnitById('atlas-as7-d')).toBeUndefined();
      expect(service.getAllUnits().map(({ id }) => id)).toEqual(['custom-1']);
    });

    it('should be a no-op when index is uninitialized', () => {
      const fresh = new UnitSearchService();
      expect(() => fresh.removeFromIndex('atlas-as7-d')).not.toThrow();
    });
  });

  describe('rebuildIndex()', () => {
    it('should reload units and rebuild index', async () => {
      await service.initialize();
      await service.rebuildIndex();

      expect(getCanonicalUnitService().getIndex).toHaveBeenCalledTimes(2);
      expect(customUnitApiService.list).toHaveBeenCalledTimes(2);
    });

    it('should refresh indexed data', async () => {
      await service.initialize();
      (getCanonicalUnitService().getIndex as jest.Mock).mockResolvedValue([
        { ...mockCanonicalUnit, id: 'new-id', name: 'New Unit' },
      ]);
      (customUnitApiService.list as jest.Mock).mockResolvedValue([]);

      await service.rebuildIndex();

      const ids = service.getAllUnits().map((entry) => entry.id);
      expect(ids).toContain('new-id');
      expect(ids).not.toContain('custom-1');
    });
  });
});
