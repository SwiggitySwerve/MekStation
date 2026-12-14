import * as fs from 'fs';
import * as path from 'path';

import {
  getCanonicalUnitService,
  resetCanonicalUnitService,
} from '@/services/units/CanonicalUnitService';
import { customUnitApiService } from '@/services/units/CustomUnitApiService';
import { UnitSearchService } from '@/services/units/UnitSearchService';
import { Era } from '@/types/enums/Era';
import { RulesLevel } from '@/types/enums/RulesLevel';
import { TechBase } from '@/types/enums/TechBase';
import { WeightClass } from '@/types/enums/WeightClass';
import { ICustomUnitIndexEntry } from '@/types/persistence/UnitPersistence';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { IUnitIndexEntry, UnitFamily } from '@/types/unit/UnitIndex';

type ListedCustomUnit = ICustomUnitIndexEntry & { family?: UnitFamily };

const battlemechIndex = JSON.parse(
  fs.readFileSync(
    path.join(process.cwd(), 'public/data/units/battlemechs/index.json'),
    'utf8',
  ),
) as { units: Array<Record<string, unknown>> };

const aerospaceIndex = JSON.parse(
  fs.readFileSync(
    path.join(process.cwd(), 'public/data/units/aerospace/index.json'),
    'utf8',
  ),
) as { units: Array<Record<string, unknown>> };

const realBattleMechTomahawk = battlemechIndex.units.find(
  (row) => row.id === 'tomahawk-c',
);
const realAerospaceTomahawk = aerospaceIndex.units.find(
  (row) => row.id === 'tomahawk-c',
);

if (!realBattleMechTomahawk || !realAerospaceTomahawk) {
  throw new Error('Expected shipped tomahawk-c collision entries in catalogs');
}

function makeCustomRow(
  overrides: Partial<ListedCustomUnit> & { id: string; unitType: string },
): ListedCustomUnit {
  return {
    chassis: 'Custom Chassis',
    variant: 'V1',
    tonnage: 50,
    techBase: TechBase.INNER_SPHERE,
    era: Era.CLAN_INVASION,
    rulesLevel: RulesLevel.STANDARD,
    weightClass: WeightClass.MEDIUM,
    currentVersion: 1,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

describe('UnitSearchService family identity and duplicate-ID isolation', () => {
  let listSpy: jest.SpyInstance;
  let originalFetch: typeof globalThis.fetch;

  beforeEach(() => {
    originalFetch = globalThis.fetch;
    resetCanonicalUnitService();

    // Serve real shipped tomahawk-c rows from the actual catalog files at the fetch boundary.
    globalThis.fetch = jest.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input), 'http://localhost').pathname;
      if (url === '/data/units/battlemechs/index.json') {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            version: 'real',
            units: [realBattleMechTomahawk],
          }),
        } as Response;
      }
      if (url === '/data/units/aerospace/index.json') {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            version: 'real',
            units: [realAerospaceTomahawk],
          }),
        } as Response;
      }
      return { ok: false, status: 404, json: async () => null } as Response;
    }) as typeof fetch;

    listSpy = jest.spyOn(customUnitApiService, 'list').mockResolvedValue([]);
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    jest.restoreAllMocks();
    resetCanonicalUnitService();
  });

  it('preserves custom unit families and isolates colliding tomahawk-c across canonical and custom families', async () => {
    const customRows: ListedCustomUnit[] = [
      makeCustomRow({
        id: 'tomahawk-c',
        family: 'vehicles',
        chassis: 'Tomahawk',
        variant: 'Tank-C',
        tonnage: 60,
        weightClass: WeightClass.HEAVY,
        unitType: UnitType.VEHICLE,
      }),
      makeCustomRow({
        id: 'custom-mech-1',
        chassis: 'Catapult',
        variant: 'Custom-1',
        tonnage: 65,
        weightClass: WeightClass.HEAVY,
        unitType: UnitType.BATTLEMECH,
      }),
      makeCustomRow({
        id: 'custom-aero-legacy',
        // No explicit family field on wire row — must derive aerospace from unitType.
        chassis: 'Shilone',
        variant: 'Custom-A',
        tonnage: 65,
        weightClass: WeightClass.MEDIUM,
        unitType: UnitType.AEROSPACE,
      }),
      makeCustomRow({
        id: 'custom-ba-1',
        family: 'battlearmor',
        chassis: 'Elemental',
        variant: 'Custom-BA',
        tonnage: 0,
        weightClass: WeightClass.LIGHT,
        unitType: UnitType.BATTLE_ARMOR,
      }),
      makeCustomRow({
        id: 'custom-inf-1',
        family: 'infantry',
        chassis: 'Rifle Platoon',
        variant: 'Custom-Inf',
        tonnage: 0,
        weightClass: WeightClass.LIGHT,
        unitType: UnitType.INFANTRY,
      }),
      makeCustomRow({
        id: 'custom-proto-1',
        family: 'protomechs',
        chassis: 'Centaur',
        variant: 'Custom-PM',
        tonnage: 6,
        weightClass: WeightClass.MEDIUM,
        unitType: UnitType.PROTOMECH,
      }),
      makeCustomRow({
        id: 'custom-cap-1',
        family: 'capital',
        chassis: 'Leopard',
        variant: 'Custom-DS',
        tonnage: 1900,
        weightClass: WeightClass.SMALL_DROPSHIP,
        unitType: UnitType.DROPSHIP,
      }),
    ];
    listSpy.mockResolvedValue(customRows);

    const service = new UnitSearchService();
    await service.initialize();

    // Canonical BattleMech tomahawk-c is NOT overwritten by custom vehicles:tomahawk-c
    const battleMech = service.getUnitById('tomahawk-c');
    expect(battleMech).toMatchObject({
      id: 'tomahawk-c',
      name: 'Tomahawk C',
      tonnage: 100,
      unitType: UnitType.BATTLEMECH,
    });
    expect(battleMech?.family).toBeUndefined();
    expect(service.getUnitById('battlemechs:tomahawk-c')).toEqual(battleMech);

    // Canonical Aerospace tomahawk-c resolves by both qualified reference and explicit family
    const aerospace = service.getUnitById('aerospace:tomahawk-c');
    expect(aerospace).toMatchObject({
      id: 'tomahawk-c',
      family: 'aerospace',
      name: "Tomahawk 'C'",
      tonnage: 45,
      unitType: UnitType.AEROSPACE,
    });
    expect(service.getUnitById('tomahawk-c', 'aerospace')).toEqual(aerospace);

    // Custom Vehicle tomahawk-c resolves under vehicles without clobbering BattleMech or Aerospace
    const customVehicle = service.getUnitById('vehicles:tomahawk-c');
    expect(customVehicle).toMatchObject({
      id: 'tomahawk-c',
      family: 'vehicles',
      name: 'Tomahawk Tank-C',
      tonnage: 60,
      unitType: UnitType.VEHICLE,
    });
    expect(service.getUnitById('tomahawk-c', 'vehicles')).toEqual(
      customVehicle,
    );

    // Legacy unqualified BattleMech custom unit stays unqualified
    const customMech = service.getUnitById('custom-mech-1');
    expect(customMech).toMatchObject({
      id: 'custom-mech-1',
      name: 'Catapult Custom-1',
      unitType: UnitType.BATTLEMECH,
    });
    expect(customMech?.family).toBeUndefined();

    // Legacy custom Aerospace without wire family is still keyed under aerospace, never battlemechs
    expect(service.getUnitById('custom-aero-legacy')).toBeUndefined();
    expect(service.getUnitById('aerospace:custom-aero-legacy')).toMatchObject({
      id: 'custom-aero-legacy',
      family: 'aerospace',
      name: 'Shilone Custom-A',
    });

    // All other non-Mech custom families stay in their own families
    expect(service.getUnitById('custom-ba-1')).toBeUndefined();
    expect(service.getUnitById('battlearmor:custom-ba-1')?.family).toBe(
      'battlearmor',
    );
    expect(service.getUnitById('infantry:custom-inf-1')?.family).toBe(
      'infantry',
    );
    expect(service.getUnitById('protomechs:custom-proto-1')?.family).toBe(
      'protomechs',
    );
    expect(service.getUnitById('capital:custom-cap-1')?.family).toBe('capital');

    // Live MiniSearch results respect family boundaries for duplicate tomahawk-c
    const allTomahawks = service.search('Tomahawk', { family: 'all' });
    expect(allTomahawks).toHaveLength(3);
    expect(
      allTomahawks.map((u) => `${u.family ?? 'battlemechs'}:${u.id}`).sort(),
    ).toEqual([
      'aerospace:tomahawk-c',
      'battlemechs:tomahawk-c',
      'vehicles:tomahawk-c',
    ]);

    expect(service.search('Tomahawk')).toEqual([battleMech]);
    expect(service.search('Tomahawk', { family: 'aerospace' })).toEqual([
      aerospace,
    ]);
    expect(service.search('Tomahawk', { family: 'vehicles' })).toEqual([
      customVehicle,
    ]);
    expect(service.search('Shilone')).toEqual([]);
    expect(service.search('Shilone', { family: 'aerospace' })).toHaveLength(1);

    // getAllUnits default stays battlemechs; 'all' returns every family
    expect(
      service
        .getAllUnits()
        .map((u) => u.id)
        .sort(),
    ).toEqual(['custom-mech-1', 'tomahawk-c']);
    expect(service.getAllUnits('all')).toHaveLength(9);
  });

  it('supports qualified references in addToIndex and removeFromIndex without cross-family clobbering', async () => {
    const service = new UnitSearchService();
    await service.initialize();

    const customVehicle: IUnitIndexEntry = {
      id: 'vehicles:tomahawk-c',
      name: 'Tomahawk Tank-V2',
      chassis: 'Tomahawk',
      variant: 'Tank-V2',
      tonnage: 65,
      techBase: TechBase.CLAN,
      era: Era.CLAN_INVASION,
      weightClass: WeightClass.HEAVY,
      unitType: UnitType.VEHICLE,
      filePath: '',
    };

    service.addToIndex(customVehicle);
    expect(service.getUnitById('vehicles:tomahawk-c')).toMatchObject({
      id: 'tomahawk-c',
      family: 'vehicles',
      name: 'Tomahawk Tank-V2',
    });
    expect(service.getUnitById('tomahawk-c')).toMatchObject({
      id: 'tomahawk-c',
      name: 'Tomahawk C',
      tonnage: 100,
    });

    service.removeFromIndex('aerospace:tomahawk-c');
    expect(service.getUnitById('aerospace:tomahawk-c')).toBeUndefined();
    expect(service.getUnitById('tomahawk-c')?.tonnage).toBe(100);
    expect(service.getUnitById('vehicles:tomahawk-c')?.tonnage).toBe(65);
    expect(service.search('Tomahawk', { family: 'all' })).toHaveLength(2);
  });

  it('enforces explicit error and absence semantics on invalid or conflicting references and families', async () => {
    const service = new UnitSearchService();
    await service.initialize();

    // Absent entries return undefined
    expect(service.getUnitById('missing-mech')).toBeUndefined();
    expect(service.getUnitById('vehicles:tomahawk-c')).toBeUndefined();

    // Conflicting or malformed references throw via parseUnitReference
    expect(() =>
      service.getUnitById('aerospace:tomahawk-c', 'vehicles'),
    ).toThrow(/conflicts with requested family/i);
    expect(() => service.getUnitById('aerospace:')).toThrow(/requires an id/i);
    expect(() =>
      service.removeFromIndex('aerospace:tomahawk-c', 'vehicles'),
    ).toThrow(/conflicts with requested family/i);
    expect(() => service.removeFromIndex('aerospace:')).toThrow(
      /requires an id/i,
    );

    // Invalid explicit family fails closed
    expect(() => service.getAllUnits('starships' as UnitFamily)).toThrow(
      /invalid unit family/i,
    );
    expect(() =>
      service.search('Tomahawk', { family: 'starships' as UnitFamily }),
    ).toThrow(/invalid unit family/i);
    expect(() =>
      service.getUnitById('tomahawk-c', 'starships' as UnitFamily),
    ).toThrow(/invalid unit family/i);

    // Conflicting family/unitType in addToIndex throws
    expect(() =>
      service.addToIndex({
        id: 'bad-unit',
        family: 'aerospace',
        name: 'Bad Unit',
        chassis: 'Bad',
        variant: '1',
        tonnage: 50,
        techBase: TechBase.INNER_SPHERE,
        weightClass: WeightClass.MEDIUM,
        unitType: UnitType.VEHICLE,
        filePath: '',
      }),
    ).toThrow(/conflicts with unitType/i);
  });

  it('fails closed on invalid custom unit family without leaking partial index state', async () => {
    listSpy.mockResolvedValueOnce([
      makeCustomRow({
        id: 'bad-custom',
        family: 'starships' as UnitFamily,
        unitType: UnitType.BATTLEMECH,
      }),
    ]);

    const service = new UnitSearchService();
    await expect(service.initialize()).rejects.toThrow(/invalid unit family/i);

    // No partial canonical state leaked after failed init
    expect(service.getAllUnits('all')).toEqual([]);
    expect(service.search('Tomahawk', { family: 'all' })).toEqual([]);
    expect(service.getUnitById('tomahawk-c')).toBeUndefined();

    // Subsequent clean initialize succeeds
    listSpy.mockResolvedValueOnce([]);
    await expect(service.initialize()).resolves.toBeUndefined();
    expect(service.getUnitById('tomahawk-c')?.tonnage).toBe(100);
    expect(service.getUnitById('aerospace:tomahawk-c')?.tonnage).toBe(45);
    // Sanity check canonical service still accessible
    expect(
      await getCanonicalUnitService().getIndex({ family: 'all' }),
    ).toHaveLength(2);
  });
});
