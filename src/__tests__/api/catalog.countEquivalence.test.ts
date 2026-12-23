/**
 * Real-service equivalence tests for /api/catalog count-only mode.
 *
 * Proves that `GET /api/catalog?countOnly=true` matches `GET /api/catalog`
 * count semantics exactly across filtering, row-skipping, missing-family TTL,
 * malformed indexes, cache invalidation, and shipped unit families — while
 * performing zero unit-file reads / BV enrichment and omitting the `data` payload.
 *
 * @spec openspec/specs/unit-services/spec.md
 * @spec openspec/specs/api-layer/spec.md
 * @spec openspec/changes/complete-designer-journey/specs/unit-comparison/spec.md
 */

import type { NextApiRequest, NextApiResponse } from 'next';

import * as fs from 'fs';
import { createMocks } from 'node-mocks-http';
import * as os from 'os';
import * as path from 'path';

import type { RawUnitIndexEntry } from '@/services/units/unitIndexMapper';

import handler from '@/pages/api/catalog';
import { MISSING_FAMILY_TTL_MS } from '@/services/units/CanonicalUnitService';
import {
  getNodeCanonicalUnitService,
  resetNodeCanonicalUnitService,
} from '@/services/units/NodeCanonicalUnitService';
import { UNIT_FAMILIES, type UnitFamily } from '@/types/unit/UnitIndex';

const REAL_PROJECT_ROOT = path.resolve(__dirname, '../../..');

interface CatalogJsonResponse {
  success: boolean;
  count?: number;
  data?: unknown[];
  error?: string;
}

function readShippedRow(family: UnitFamily, id: string): RawUnitIndexEntry {
  const indexPath = path.join(
    REAL_PROJECT_ROOT,
    'public/data/units',
    family,
    'index.json',
  );
  const parsed = JSON.parse(fs.readFileSync(indexPath, 'utf-8')) as {
    units: RawUnitIndexEntry[];
  };
  const row = parsed.units.find((entry) => entry.id === id);
  if (!row) {
    throw new Error(`Missing shipped row ${family}:${id}`);
  }
  return row;
}

function copyShippedUnit(
  targetRoot: string,
  family: UnitFamily,
  row: RawUnitIndexEntry,
): void {
  const src = path.join(
    REAL_PROJECT_ROOT,
    'public/data/units',
    family,
    row.path,
  );
  const dst = path.join(targetRoot, 'public/data/units', family, row.path);
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  fs.copyFileSync(src, dst);
}

function writeIndex(
  targetRoot: string,
  family: UnitFamily,
  rows: readonly unknown[],
  totalUnitsOverride?: number,
): void {
  const dir = path.join(targetRoot, 'public/data/units', family);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(
    path.join(dir, 'index.json'),
    JSON.stringify({
      version: `test-${family}`,
      generatedAt: '2026-12-14T00:00:00.000Z',
      totalUnits: totalUnitsOverride ?? rows.length,
      units: rows,
    }),
  );
}

async function callCatalog(
  query: Record<string, string>,
): Promise<{ status: number; body: CatalogJsonResponse; rawBytes: number }> {
  const { req, res } = createMocks<NextApiRequest, NextApiResponse>({
    method: 'GET',
    query,
  });
  await handler(req, res);
  const raw = res._getData() as string;
  return {
    status: res._getStatusCode(),
    body: JSON.parse(raw) as CatalogJsonResponse,
    rawBytes: Buffer.byteLength(raw, 'utf-8'),
  };
}

describe('/api/catalog countOnly exact equivalence (real NodeCanonicalUnitService)', () => {
  const tempDirs: string[] = [];

  function makeTempRoot(): string {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mek-catalog-count-'));
    tempDirs.push(dir);
    return dir;
  }

  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
    resetNodeCanonicalUnitService();
    while (tempDirs.length > 0) {
      fs.rmSync(tempDirs.pop()!, { recursive: true, force: true });
    }
  });

  it('matches full /api/catalog count exactly (including skipped invalid rows, missing unit files, and search) with zero BV unit reads and no data payload', async () => {
    const root = makeTempRoot();
    const atlas = readShippedRow('battlemechs', 'atlas-as7-d');
    const locust = readShippedRow('battlemechs', 'locust-lct-1v');
    const missingUnitRow: RawUnitIndexEntry = {
      ...locust,
      id: 'missing-file-mech',
      chassis: 'Ghost',
      model: 'GHT-1',
      path: 'does-not-exist/ghost.json',
    };
    const invalidRow = {
      id: 'corrupt-row',
      chassis: 'Corrupt',
      model: 'BAD-1',
      tonnage: 50,
      techBase: 'INNER_SPHERE',
      unitType: 'NOT_A_REAL_UNIT_TYPE',
      path: 'corrupt.json',
    };

    copyShippedUnit(root, 'battlemechs', atlas);
    copyShippedUnit(root, 'battlemechs', locust);
    // Deliberately set stale totalUnits=999 and include an unmappable row to prove
    // countOnly uses the exact mapped index (3 usable rows), never totalUnits or raw length (4).
    writeIndex(
      root,
      'battlemechs',
      [atlas, locust, missingUnitRow, invalidRow],
      999,
    );

    const carrier = readShippedRow('vehicles', 'ac-2-carrier');
    copyShippedUnit(root, 'vehicles', carrier);
    writeIndex(root, 'vehicles', [carrier], 500);

    jest.spyOn(process, 'cwd').mockReturnValue(root);
    resetNodeCanonicalUnitService();

    const service = getNodeCanonicalUnitService();
    const getByIdSpy = jest.spyOn(service, 'getByIdSync');
    const getIndexWithBVSpy = jest.spyOn(service, 'getIndexWithBV');

    const countOnlyRes = await callCatalog({ countOnly: 'true' });
    expect(countOnlyRes.status).toBe(200);
    expect(countOnlyRes.body).toEqual({ success: true, count: 3 });
    expect(Object.keys(countOnlyRes.body).sort()).toEqual(['count', 'success']);
    expect(getByIdSpy).not.toHaveBeenCalled();
    expect(getIndexWithBVSpy).not.toHaveBeenCalled();

    const picker = await callCatalog({ includeBV: 'false' });
    expect(picker.status).toBe(200);
    expect(picker.body.count).toBe(countOnlyRes.body.count);
    expect(getByIdSpy).not.toHaveBeenCalled();
    expect(getIndexWithBVSpy).not.toHaveBeenCalled();
    const fullRes = await callCatalog({});
    expect(fullRes.status).toBe(200);
    expect(fullRes.body.count).toBe(countOnlyRes.body.count);
    expect(fullRes.body.data).toHaveLength(3);
    expect(picker.body.data).toEqual(
      fullRes.body.data?.map((entry) => {
        const { bv: _bv, ...fields } = entry as Record<string, unknown>;
        return fields;
      }),
    );
    expect(countOnlyRes.rawBytes).toBeLessThan(fullRes.rawBytes);
    expect(getIndexWithBVSpy).toHaveBeenCalledTimes(1);

    // Search parity across name, chassis, variant, case-insensitivity, and empty matches
    for (const search of ['atlas', 'AS7-D', 'GHOST', 'nonexistent-xyz', '']) {
      const searchCount = await callCatalog({ countOnly: 'true', search });
      const searchFull = await callCatalog({ search });
      expect(searchCount.status).toBe(200);
      expect(searchCount.body.count).toBe(searchFull.body.count);
      expect(
        Object.prototype.hasOwnProperty.call(searchCount.body, 'data'),
      ).toBe(false);
    }

    // Non-mech family parity with zero unit reads on fresh service
    resetNodeCanonicalUnitService();
    const vehicleService = getNodeCanonicalUnitService();
    const vehicleByIdSpy = jest.spyOn(vehicleService, 'getByIdSync');
    const vehicleCount = await callCatalog({
      countOnly: 'true',
      family: 'vehicles',
    });
    expect(vehicleCount.status).toBe(200);
    expect(vehicleCount.body).toEqual({ success: true, count: 1 });
    expect(vehicleByIdSpy).not.toHaveBeenCalled();

    const vehicleFull = await callCatalog({ family: 'vehicles' });
    expect(vehicleFull.body.count).toBe(vehicleCount.body.count);
  });

  it.each(['missing', 'malformed'])(
    'distinguishes a %s picker index from a search with no matches',
    async (problem) => {
      const root = makeTempRoot();
      jest.spyOn(process, 'cwd').mockReturnValue(root);
      resetNodeCanonicalUnitService();
      if (problem === 'malformed') {
        writeIndex(root, 'vehicles', []);
        fs.writeFileSync(
          path.join(root, 'public/data/units/vehicles/index.json'),
          '{broken',
        );
      }
      const query = {
        family: 'vehicles',
        search: 'absent',
        includeBV: 'false',
      };
      expect((await callCatalog({ ...query, countOnly: '1' })).body).toEqual({
        success: true,
        count: 0,
      });
      const unavailable = await callCatalog(query);
      expect(unavailable.status).toBe(500);
      expect(unavailable.body).toEqual({
        success: false,
        error: 'Catalog index unavailable',
      });

      writeIndex(root, 'vehicles', [
        readShippedRow('vehicles', 'ac-2-carrier'),
      ]);
      getNodeCanonicalUnitService().clearCache();
      const empty = await callCatalog(query);
      expect(empty.status).toBe(200);
      expect(empty.body).toEqual({ success: true, count: 0, data: [] });
    },
  );

  it('preserves missing-family TTL, malformed index fallback, and clearCache() invalidation', async () => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date('2026-12-14T00:00:00Z'));

    const root = makeTempRoot();
    jest.spyOn(process, 'cwd').mockReturnValue(root);
    resetNodeCanonicalUnitService();

    // Missing family returns 0 identically
    expect((await callCatalog({ countOnly: 'true' })).body).toEqual({
      success: true,
      count: 0,
    });
    expect((await callCatalog({})).body).toEqual({
      success: true,
      data: [],
      count: 0,
    });

    // Write a real index while missing-family TTL is still active
    const atlas = readShippedRow('battlemechs', 'atlas-as7-d');
    const locust = readShippedRow('battlemechs', 'locust-lct-1v');
    copyShippedUnit(root, 'battlemechs', atlas);
    copyShippedUnit(root, 'battlemechs', locust);
    writeIndex(root, 'battlemechs', [atlas]);

    jest.advanceTimersByTime(MISSING_FAMILY_TTL_MS - 1);
    expect((await callCatalog({ countOnly: 'true' })).body.count).toBe(0);

    // After TTL expires, countOnly sees the new catalog and matches full catalog
    jest.advanceTimersByTime(1);
    expect((await callCatalog({ countOnly: 'true' })).body).toEqual({
      success: true,
      count: 1,
    });
    expect((await callCatalog({})).body.count).toBe(1);

    // Update index on disk; cached until clearCache(), refreshed immediately after
    writeIndex(root, 'battlemechs', [atlas, locust]);
    expect((await callCatalog({ countOnly: 'true' })).body.count).toBe(1);

    getNodeCanonicalUnitService().clearCache();
    expect((await callCatalog({ countOnly: 'true' })).body).toEqual({
      success: true,
      count: 2,
    });
    expect((await callCatalog({})).body.count).toBe(2);

    // Malformed index JSON falls back to count 0 identically on both paths
    fs.writeFileSync(
      path.join(root, 'public/data/units/battlemechs/index.json'),
      '{not-valid-json',
    );
    getNodeCanonicalUnitService().clearCache();
    expect((await callCatalog({ countOnly: 'true' })).body).toEqual({
      success: true,
      count: 0,
    });
    expect((await callCatalog({})).body).toEqual({
      success: true,
      data: [],
      count: 0,
    });
  });

  it('matches mapped index length across all seven shipped unit families with zero unit reads', async () => {
    resetNodeCanonicalUnitService();
    const service = getNodeCanonicalUnitService();
    const getByIdSpy = jest.spyOn(service, 'getByIdSync');

    for (const family of UNIT_FAMILIES) {
      const res = await callCatalog({ countOnly: 'true', family });
      const expectedCount = service.getIndexSync({ family }).length;
      expect(res.status).toBe(200);
      expect(res.body).toEqual({ success: true, count: expectedCount });
      expect(Object.prototype.hasOwnProperty.call(res.body, 'data')).toBe(
        false,
      );
    }

    expect(getByIdSpy).not.toHaveBeenCalled();
  });
});
