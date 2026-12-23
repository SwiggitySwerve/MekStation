/**
 * 0c-UUID-001: mount instance ids minted by the loader were random UUIDs, so
 * VAL-UNIV-015 issue fields (`criticalSlots.<instanceId>`) differed on every
 * load of the same committed unit. The field must name the real mount (the
 * editor routes on it) and must be the same on every load.
 */
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import { load } from '@/services/units/unitLoaderService/__tests__/mountInstanceIdDeterministic.test-helpers';
import { parseUnit } from '@/services/units/unitLoaderService/unitContractAdapter';
import { UnitLoaderService } from '@/services/units/unitLoaderService/unitLoader';
import {
  getUnitRepository,
  resetUnitRepository,
} from '@/services/units/UnitRepository';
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
beforeAll(async () => {
  await getEquipmentRegistry().initialize();
  await getEquipmentLookupService().initialize();
});

describe('mount ids across repeated save, close and reopen (real UnitRepository over SQLite)', () => {
  // The property itself: load Atlas AS7-D, save it, close the database, reopen it, then save the
  // reopened unit, close, reopen again. The mount ids of the two reopens must be equal. The real
  // serializer, UnitRepository (a real SQLite file) and loader are used; nothing is mocked but the
  // equipment file reader.
  const sqliteOpen = (dbPath: string) => {
    resetSQLiteService();
    resetUnitRepository();
    getSQLiteService({ path: dbPath }).initialize();
    return getUnitRepository();
  };
  const sqliteClose = () => {
    getSQLiteService().close();
    resetSQLiteService();
    resetUnitRepository();
  };
  const saved = (state: ReturnType<typeof load>) =>
    JSON.parse(
      JSON.stringify(
        serializeCustomUnitState(state, {
          id: state.id,
          chassis: state.chassis,
          variant: state.model,
          era: Era.LATE_SUCCESSION_WARS,
        }),
      ),
    );

  it('gives the same mount ids on the first and the second reopen of Atlas AS7-D', () => {
    const dir = mkdtempSync(join(tmpdir(), 'mount-ids-'));
    const dbPath = join(dir, 'units.db');
    try {
      const atlas = JSON.parse(
        readFileSync(
          join(
            process.cwd(),
            'public/data/units/battlemechs/2-star-league/standard/Atlas AS7-D.json',
          ),
          'utf8',
        ),
      );
      // Save 1: the freshly loaded canonical unit.
      let repo = sqliteOpen(dbPath);
      const first = load(atlas);
      const created = repo.create({
        chassis: first.chassis,
        variant: first.model,
        data: saved(first),
      });
      expect(created.success).toBe(true);
      const id = (created.data as { id: string }).id;
      sqliteClose();

      // Reopen 1, then save 2: the reopened unit written back as a new version.
      repo = sqliteOpen(dbPath);
      const row1 = repo.getById(id);
      expect(row1).not.toBeNull();
      const reopened1 = new UnitLoaderService().mapToUnitState(
        parseUnit(JSON.parse(row1!.data)),
        false,
      );
      const updated = repo.update(id, { data: saved(reopened1) });
      expect(updated.success).toBe(true);
      sqliteClose();

      // Reopen 2 from what save 2 wrote.
      repo = sqliteOpen(dbPath);
      const row2 = repo.getById(id);
      expect(row2!.currentVersion).toBe(2);
      const reopened2 = new UnitLoaderService().mapToUnitState(
        parseUnit(JSON.parse(row2!.data)),
        false,
      );
      sqliteClose();

      const ids1 = reopened1.equipment.map((m) => m.instanceId);
      const ids2 = reopened2.equipment.map((m) => m.instanceId);
      expect(ids2).toEqual(ids1);
      expect(new Set(ids1).size).toBe(ids1.length);
      // Not vacuous: Atlas's heat sinks are listed as equipment in the saved document, and every
      // mount id on the reopened unit comes from the unit's content, none from a random draw.
      expect(
        reopened1.equipment.filter((m) => /heat-sink/.test(m.equipmentId))
          .length,
      ).toBeGreaterThan(0);
      expect(ids1.filter((x) => !x.startsWith('mount:'))).toEqual([]);
    } finally {
      try {
        getSQLiteService().close();
      } catch {
        // already closed
      }
      resetSQLiteService();
      resetUnitRepository();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
