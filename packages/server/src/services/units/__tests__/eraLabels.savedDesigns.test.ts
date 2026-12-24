import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import { getUnitRepository } from '@/services/units/UnitRepository';
import { Era } from '@/types/temporal/Era';

beforeEach(() => {
  resetSQLiteService();
  getSQLiteService({ path: ':memory:' }).initialize();
});
afterEach(() => resetSQLiteService());

function save(variant: string, facts: Record<string, unknown>): string {
  const created = getUnitRepository().create({
    chassis: 'Era',
    variant,
    data: { unitType: 'BattleMech', tonnage: 50, ...facts },
  });
  if (!created.success) throw new Error(created.error.message);
  return created.data.id;
}

it('lists a saved design under the era of its year', () => {
  const dated = save('Dated', { year: 3075, era: 'CIVIL_WAR' });
  const undated = save('Undated', { era: 'CIVIL_WAR' });

  const listed = new Map(
    getUnitRepository()
      .list()
      .map((row) => [row.id, row.era]),
  );
  expect(listed.get(dated)).toBe(Era.JIHAD);
  expect(listed.get(undated)).toBe('CIVIL_WAR');

  // The saved design itself is not rewritten.
  const record = getUnitRepository().getById(dated)!;
  expect(record.era).toBe('CIVIL_WAR');
  expect(JSON.parse(record.data).era).toBe('CIVIL_WAR');
});
