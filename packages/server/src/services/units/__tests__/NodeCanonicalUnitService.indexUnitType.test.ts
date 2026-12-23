/**
 * Browser and Node canonical services must map a raw index row the same way,
 * and take `unitType` from the row instead of assuming BattleMech.
 */

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import {
  MECH_ROW,
  VEHICLE_ROW,
  INDEX,
  BAD_ROW,
  NO_PATH_ROW,
} from '@/services/units/__tests__/canonicalIndexRows.test-helpers';
import { CanonicalUnitService } from '@/services/units/CanonicalUnitService';
import { NodeCanonicalUnitService } from '@/services/units/NodeCanonicalUnitService';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { logger } from '@/utils/logger';

describe('canonical index unitType', () => {
  let tempRoot: string;

  function writeIndex(index: { units: readonly unknown[] }): void {
    const dir = path.join(tempRoot, 'public/data/units/battlemechs');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'index.json'), JSON.stringify(index));
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => index,
    });
  }

  beforeEach(() => {
    tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ul09a-'));
    writeIndex(INDEX);
  });

  afterEach(() => {
    fs.rmSync(tempRoot, { recursive: true, force: true });
  });

  it('Node service keeps BattleMech for rows without unitType and reads Vehicle', () => {
    const entries = new NodeCanonicalUnitService(tempRoot).getIndexSync();
    expect(entries.map((e) => e.unitType)).toEqual([
      UnitType.BATTLEMECH,
      UnitType.VEHICLE,
    ]);
  });

  it('both services return identical entries for the same raw index', async () => {
    const browser = await new CanonicalUnitService().getIndex();
    const node = new NodeCanonicalUnitService(tempRoot).getIndexSync();
    expect(node).toEqual(browser);
  });

  describe('index rows that fail to map', () => {
    let warn: jest.SpyInstance;

    beforeEach(() => {
      writeIndex({ units: [MECH_ROW, BAD_ROW, VEHICLE_ROW] });
      warn = jest.spyOn(logger, 'warn').mockImplementation(() => {});
    });

    afterEach(() => warn.mockRestore());

    it('are skipped by the Node service and not loadable by id there either', () => {
      // A real unit file at the skipped row's path: Node must not load it.
      fs.copyFileSync(
        path.join(
          process.cwd(),
          'public/data/units/battlemechs/2-star-league/standard/Atlas AS7-D.json',
        ),
        path.join(tempRoot, 'public/data/units/battlemechs/bad-row.json'),
      );
      const service = new NodeCanonicalUnitService(tempRoot);
      expect(service.getIndexSync().map((e) => e.id)).toEqual([
        'atlas-as7-d',
        'demolisher-ii',
      ]);
      expect(service.getByIdSync('bad-row')).toBeNull();
      expect(warn).toHaveBeenCalledWith(
        expect.stringMatching(/bad-row.*Hovercraft/),
      );
    });

    it('name the row in the log whatever the failure, and a null row does not stop Node', async () => {
      writeIndex({ units: [MECH_ROW, NO_PATH_ROW, null] });
      expect(
        new NodeCanonicalUnitService(tempRoot).getIndexSync().map((e) => e.id),
      ).toEqual(['atlas-as7-d']);
      expect(
        (await new CanonicalUnitService().getIndex()).map((e) => e.id),
      ).toEqual(['atlas-as7-d']);
      expect(warn).toHaveBeenCalledWith(expect.stringMatching(/1 "no-path"/));
      expect(warn).toHaveBeenCalledWith(expect.stringMatching(/2 "\?"/));
    });
  });
});
