/**
 * The browser's canonical service takes `unitType` from a raw index row instead
 * of assuming BattleMech. The server's NodeCanonicalUnitService.indexUnitType
 * test compares the disk reader with it.
 */

import { TechBase } from '@/types/enums/TechBase';
import { WeightClass } from '@/types/enums/WeightClass';
import { Era } from '@/types/temporal/Era';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { logger } from '@/utils/logger';

import { CanonicalUnitService } from '../CanonicalUnitService';
import { mapRawIndexEntry } from '../unitIndexMapper';
import {
  MECH_ROW,
  VEHICLE_ROW,
  INDEX,
  BAD_ROW,
} from './canonicalIndexRows.test-helpers';

function serveIndex(index: { units: readonly unknown[] }): void {
  global.fetch = jest.fn().mockResolvedValue({
    ok: true,
    json: async () => index,
  });
}

describe('canonical index unitType', () => {
  beforeEach(() => serveIndex(INDEX));

  it('browser service keeps BattleMech for rows without unitType and reads Vehicle', async () => {
    const entries = await new CanonicalUnitService().getIndex();
    expect(entries.map((e) => e.unitType)).toEqual([
      UnitType.BATTLEMECH,
      UnitType.VEHICLE,
    ]);
  });

  it('rejects a unitType that is not a known UnitType instead of defaulting to BattleMech', () => {
    expect(() =>
      mapRawIndexEntry({ ...VEHICLE_ROW, unitType: 'Hovercraft' }),
    ).toThrow(/demolisher-ii.*Hovercraft/);
  });

  it.each(['', null])(
    'rejects unitType %p instead of treating it as absent',
    (unitType) => {
      expect(() =>
        mapRawIndexEntry({
          ...VEHICLE_ROW,
          unitType: unitType as unknown as string,
        }),
      ).toThrow(/demolisher-ii/);
    },
  );

  it('maps a mech row to the exact entry, including its site-root filePath', () => {
    expect(mapRawIndexEntry({ ...MECH_ROW, techBase: 'MIXED' })).toEqual({
      id: 'atlas-as7-d',
      name: 'Atlas AS7-D',
      chassis: 'Atlas',
      variant: 'AS7-D',
      tonnage: 100,
      techBase: TechBase.INNER_SPHERE,
      isMixedTech: true,
      era: Era.STAR_LEAGUE,
      weightClass: WeightClass.ASSAULT,
      unitType: UnitType.BATTLEMECH,
      filePath:
        '/data/units/battlemechs/3-succession-wars/assault/Atlas AS7-D.json',
      year: 2750,
      role: undefined,
      rulesLevel: undefined,
      cost: undefined,
      bv: undefined,
    });
  });

  it.each(['constructor', 'toString', '__proto__'])(
    'falls back to Inner Sphere for the inherited object key %s',
    (techBase) => {
      expect(mapRawIndexEntry({ ...MECH_ROW, techBase }).techBase).toBe(
        TechBase.INNER_SPHERE,
      );
    },
  );

  describe('index rows that fail to map', () => {
    let warn: jest.SpyInstance;

    beforeEach(() => {
      serveIndex({ units: [MECH_ROW, BAD_ROW, VEHICLE_ROW] });
      warn = jest.spyOn(logger, 'warn').mockImplementation(() => {});
    });

    afterEach(() => warn.mockRestore());

    it('are skipped, logged once and the partial index cached by the browser service', async () => {
      const service = new CanonicalUnitService();
      expect((await service.getIndex()).map((e) => e.id)).toEqual([
        'atlas-as7-d',
        'demolisher-ii',
      ]);
      await service.query({});
      expect(global.fetch).toHaveBeenCalledTimes(1);
      expect(warn).toHaveBeenCalledTimes(1);
      expect(warn).toHaveBeenCalledWith(
        expect.stringMatching(/bad-row.*Hovercraft/),
      );
    });

    it('do not fail a strict browser load of the rows that did map', async () => {
      // The service guards a unit's shape before caching it: serve a unit file.
      const unit = {
        id: 'atlas-as7-d',
        chassis: 'Atlas',
        unitType: 'BattleMech',
        tonnage: 100,
      };
      global.fetch = jest.fn(async (url: string) => ({
        ok: true,
        json: async () => (url.endsWith('/index.json') ? INDEX : unit),
      })) as unknown as typeof fetch;
      const service = new CanonicalUnitService();
      expect(await service.getIndex({ strict: true })).toHaveLength(2);
      await expect(
        service.getById('atlas-as7-d', { strict: true }),
      ).resolves.not.toBeNull();
      await expect(
        service.getById('bad-row', { strict: true }),
      ).resolves.toBeNull();
    });
  });
});
