import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import { strictCatalogFetch } from '@/lib/multiplayer/server/__tests__/publicCatalogFetch.test-helpers';
import { datedMechRow } from '@/services/units/__tests__/eraLabels.test-helpers';
import { CanonicalUnitService } from '@/services/units/CanonicalUnitService';
import { NodeCanonicalUnitService } from '@/services/units/NodeCanonicalUnitService';
import { UnitSearchService } from '@/services/units/UnitSearchService';
import { Era } from '@/types/temporal/Era';
import { UNIT_FAMILIES, USABLE_UNIT_FAMILIES } from '@/types/unit/UnitIndex';

jest.mock('@/services/units/CustomUnitApiService', () => ({
  customUnitApiService: { list: async () => [] },
}));

describe('canonical era labels, search and filters', () => {
  let root: string;
  const originalFetch = global.fetch;
  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'era-labels-'));
    global.fetch = strictCatalogFetch(root);
  });
  afterEach(() => {
    global.fetch = originalFetch;
    fs.rmSync(root, { recursive: true, force: true });
  });

  it('uses identical year labels across every family in both services and search', async () => {
    for (const family of UNIT_FAMILIES) {
      const directory = path.join(root, 'public/data/units', family);
      fs.mkdirSync(directory, { recursive: true });
      fs.writeFileSync(
        path.join(directory, 'index.json'),
        JSON.stringify({
          units: [
            datedMechRow,
            ...[undefined, null, '', '3069', NaN, Infinity, 0, -1, 3069.5].map(
              (year, i) => ({ ...datedMechRow, id: `undated-${i}`, year }),
            ),
          ],
        }),
      );
    }
    const browser = new CanonicalUnitService();
    const node = new NodeCanonicalUnitService(root);
    for (const family of UNIT_FAMILIES) {
      const entries = await browser.getIndex({ family, strict: true });
      expect(entries).toEqual(node.getIndexSync({ family, strict: true }));
      expect(entries).toHaveLength(10);
      expect(entries.map((row) => row.era)).toEqual([
        Era.JIHAD,
        ...Array(9).fill(undefined),
      ]);
      for (const service of [browser, node]) {
        expect(
          (await service.query({ family, era: Era.JIHAD })).map(
            (row) => row.id,
          ),
        ).toEqual([datedMechRow.id]);
        expect(await service.query({ family, era: Era.CIVIL_WAR })).toEqual([]);
        expect(await service.query({ family, era: Era.IL_CLAN })).toEqual([]);
      }
    }
    const search = new UnitSearchService();
    await search.initialize();
    expect(search.getAllUnits('all')).toHaveLength(
      USABLE_UNIT_FAMILIES.length * 10,
    );
    expect(search.getUnitById(datedMechRow.id)?.era).toBe(Era.JIHAD);
    expect(search.getUnitById('undated-0', 'vehicles')?.era).toBeUndefined();
  });
});
