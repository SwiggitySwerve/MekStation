/**
 * A cold browser load of `/compare?design=...` reaches the loader before any
 * page has made the equipment registry ready. The loader must make it ready
 * through the registry's own `initialize()` before diffing, or each side is
 * compared as recorded and an untouched copy reports every mount changed.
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

const readStock = (file: string) =>
  JSON.parse(
    readFileSync(
      join(process.cwd(), 'public/data/units/battlemechs', file),
      'utf8',
    ),
  ) as Dict;

async function savedCopy(stock: Dict): Promise<Dict> {
  // Build the saved copy through the editor's own open-and-save path, which
  // needs the catalog; then drop the registry so the comparison starts cold.
  await getEquipmentRegistry().initialize();
  await getEquipmentLookupService().initialize();
  const state = new UnitLoaderService().mapToUnitState(
    parseUnit(stock, 'stock unit'),
    true,
  );
  const saved = serializeCustomUnitState(state, {
    id: 'custom-copy',
    chassis: state.chassis,
    variant: 'Copy',
    era: Era.DARK_AGE,
  }) as unknown as Dict;
  resetEquipmentRegistry();
  return saved;
}

function fetchFor(stock: Dict, saved: Dict) {
  return (url: string) => {
    const body = url.startsWith('/api/units/custom/custom-copy')
      ? { id: 'custom-copy', currentVersion: 1, parsedData: saved }
      : url.startsWith('/api/units?')
        ? { success: true, data: stock }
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
  it.each([
    '2-star-league/standard/Atlas AS7-D.json',
    // Its list is empty: only the slots of the stock record name heat sinks.
    '6-dark-age/experimental/Revenant UBM-2R7.json',
  ])('reports no changes for an untouched copy of %s', async (file) => {
    const stock = readStock(file);
    const saved = await savedCopy(stock);
    expect(getEquipmentRegistry().isReady()).toBe(false);
    const result = await loadDesignComparison(
      { id: 'custom-copy' },
      { kind: 'stock', id: String(stock.id) },
      fetchFor(stock, saved),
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
