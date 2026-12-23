/**
 * A cold browser load of `/compare?design=...` reaches the loader before any
 * page has made the equipment registry ready. The loader must make it ready
 * through the registry's own `initialize()` before diffing, or each side is
 * compared as recorded and an untouched copy reports every mount changed.
 *
 * @spec openspec/specs/unit-comparison/spec.md
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { loadDesignComparison } from '@/pages-modules/compare/designCompareLoader';
import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import {
  getEquipmentRegistry,
  resetEquipmentRegistry,
} from '@/services/equipment/EquipmentRegistry';
import { parseUnit } from '@/services/units/unitLoaderService/unitContractAdapter';
import { UnitLoaderService } from '@/services/units/unitLoaderService/unitLoader';
import { Era } from '@/types/temporal/Era';
import { serializeCustomUnitState } from '@/utils/serialization/CustomUnitSerializer';

jest.mock('@/services/equipment/EquipmentFileReader', () => ({
  readJsonFile: async (file: string) =>
    JSON.parse(
      readFileSync(
        join(process.cwd(), 'public/data/equipment/official', file),
        'utf8',
      ),
    ),
}));

type Dict = Record<string, unknown>;

const stockAtlas = JSON.parse(
  readFileSync(
    join(
      process.cwd(),
      'public/data/units/battlemechs/2-star-league/standard/Atlas AS7-D.json',
    ),
    'utf8',
  ),
) as Dict;

let savedAtlas: Dict;

beforeAll(async () => {
  // Build the saved copy through the editor's own open-and-save path, which
  // needs the catalog; then drop the registry so the comparison starts cold.
  await getEquipmentRegistry().initialize();
  await getEquipmentLookupService().initialize();
  const state = new UnitLoaderService().mapToUnitState(
    parseUnit(stockAtlas, 'stock Atlas'),
    false,
  );
  savedAtlas = serializeCustomUnitState(state, {
    id: 'custom-atlas',
    chassis: 'Atlas',
    variant: 'Copy',
    era: Era.DARK_AGE,
  }) as unknown as Dict;
  resetEquipmentRegistry();
});

function fetchFor(saved: Dict) {
  return (url: string) => {
    const body = url.startsWith('/api/units/custom/custom-atlas')
      ? { id: 'custom-atlas', currentVersion: 1, parsedData: saved }
      : url.startsWith('/api/units?')
        ? { success: true, data: stockAtlas }
        : undefined;
    if (!body) return Promise.reject(new Error(`unexpected ${url}`));
    return Promise.resolve({
      ok: true,
      status: 200,
      json: () => Promise.resolve(body),
    });
  };
}

describe('loadDesignComparison on a cold catalog', () => {
  it('reports no changes for an untouched Atlas copy', async () => {
    expect(getEquipmentRegistry().isReady()).toBe(false);
    const result = await loadDesignComparison(
      { id: 'custom-atlas' },
      { kind: 'stock', id: String(stockAtlas.id) },
      fetchFor(savedAtlas),
    );
    expect(result.status).toBe('ready');
    if (result.status !== 'ready') return;
    expect({
      added: result.diff.equipment.added.length,
      removed: result.diff.equipment.removed.length,
    }).toEqual({ added: 0, removed: 0 });
    expect(result.diff.equipment.unchangedCount).toBeGreaterThan(0);
    expect(result.diff.warnings).toEqual([]);
    expect(getEquipmentRegistry().isReady()).toBe(true);
  });
});
