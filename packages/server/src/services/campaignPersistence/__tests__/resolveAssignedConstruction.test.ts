/**
 * Server-trusted construction for one campaign roster assignment.
 *
 * A custom unit resolves only its assigned saved revision, read through the
 * caller's SQLite handle; a built-in resolves the bundled catalog design of
 * its own family. Nothing from the incoming client reaches the result, and
 * a missing or inconsistent source is null with no fallback.
 *
 * @spec openspec/changes/preserve-design-and-campaign-unit-identity/specs/unit-entity-model/spec.md
 */

import Database from 'better-sqlite3';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import type { IRosterUnitProjection } from '@/types/campaign/RosterUnitProjection';

import { resolveAssignedConstruction } from '@/services/campaignPersistence/resolveAssignedConstruction';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import { MIGRATIONS } from '@/services/persistence/SQLiteService.migrations';
import { getNodeCanonicalUnitService } from '@/services/units/NodeCanonicalUnitService';
import {
  getUnitRepository,
  resetUnitRepository,
} from '@/services/units/UnitRepository';
import { resetVersionRepository } from '@/services/units/VersionRepository';

import atlas from '../../../../../../public/data/units/battlemechs/2-star-league/standard/Atlas AS7-D.json';

type Assignment = Pick<
  IRosterUnitProjection,
  'unitRef' | 'unitSource' | 'sourceVersion'
>;

function design(leftArm: number): Record<string, unknown> {
  return {
    ...atlas,
    id: 'forged-inner-id',
    chassis: 'Forged Chassis',
    variant: 'FORGED-1',
    designNotes: `revision with left arm ${leftArm}`,
    armor: {
      ...atlas.armor,
      allocation: { ...atlas.armor.allocation, LEFT_ARM: leftArm },
    },
  };
}

function resolved(
  db: Database.Database,
  unit: Assignment,
): Record<string, unknown> | null {
  const json = resolveAssignedConstruction(db, unit);
  return json === null ? null : (JSON.parse(json) as Record<string, unknown>);
}

function leftArm(value: Record<string, unknown> | null): unknown {
  const armor = value?.armor as
    | { allocation: Record<string, unknown> }
    | undefined;
  return armor?.allocation.LEFT_ARM;
}

describe('resolveAssignedConstruction — saved revisions', () => {
  let dir: string;
  let db: Database.Database;
  let unitRef: string;

  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'assigned-construction-'));
    resetSQLiteService();
    resetUnitRepository();
    resetVersionRepository();
    getSQLiteService({ path: path.join(dir, 'units.db') }).initialize();
    db = getSQLiteService().getDatabase();
    const created = getUnitRepository().create({
      chassis: 'Atlas',
      variant: 'AS7-ASSIGNED',
      data: design(30),
    });
    if (!created.success || !created.data) throw new Error('create failed');
    unitRef = created.data.id;
    expect(
      getUnitRepository().update(unitRef, { data: design(10) }).success,
    ).toBe(true);
  });

  afterEach(async () => {
    resetVersionRepository();
    resetUnitRepository();
    resetSQLiteService();
    await rm(dir, { recursive: true, force: true, maxRetries: 3 });
  });

  it('returns each assigned revision in full, never the latest save', () => {
    const first = resolved(db, {
      unitRef,
      unitSource: 'custom',
      sourceVersion: 1,
    });
    const second = resolved(db, {
      unitRef,
      unitSource: 'custom',
      sourceVersion: 2,
    });
    expect(leftArm(first)).toBe(30);
    expect(leftArm(second)).toBe(10);
    // The full design survives, not only the combat projection.
    expect(first?.designNotes).toBe('revision with left arm 30');
    expect(second?.designNotes).toBe('revision with left arm 10');
  });

  it('takes identity, chassis and variant from the library row', () => {
    const first = resolved(db, {
      unitRef,
      unitSource: 'custom',
      sourceVersion: 1,
    });
    expect(first).toMatchObject({
      id: unitRef,
      chassis: 'Atlas',
      variant: 'AS7-ASSIGNED',
    });
    const stored = db
      .prepare(
        'SELECT data FROM unit_versions WHERE unit_id = ? AND version = 1',
      )
      .get(unitRef) as { data: string };
    expect(JSON.parse(stored.data).id).toBe('forged-inner-id');
  });

  it.each([3, 0, -1, 1.5, Number.NaN, undefined, '1'])(
    'returns null for unavailable or unsafe version %p',
    (sourceVersion) => {
      expect(
        resolveAssignedConstruction(db, {
          unitRef,
          unitSource: 'custom',
          sourceVersion: sourceVersion as number,
        }),
      ).toBeNull();
    },
  );

  it('returns null when the assignment forges its source or family', () => {
    for (const unit of [
      { unitRef, unitSource: 'canonical', sourceVersion: 1 },
      { unitRef, unitSource: undefined, sourceVersion: 1 },
      { unitRef, unitSource: 'bogus', sourceVersion: 1 },
      {
        unitRef: `vehicles:${unitRef}`,
        unitSource: 'custom',
        sourceVersion: 1,
      },
      { unitRef: 'atlas-as7-d', unitSource: 'custom', sourceVersion: 1 },
      { unitRef: undefined, unitSource: 'custom', sourceVersion: 1 },
      { unitRef: 'vehicles:', unitSource: 'custom', sourceVersion: 1 },
    ]) {
      expect(resolveAssignedConstruction(db, unit as Assignment)).toBeNull();
    }
  });

  it('returns null when the stored revision disagrees with its family', () => {
    db.prepare(
      'UPDATE unit_versions SET data = ? WHERE unit_id = ? AND version = 1',
    ).run(JSON.stringify({ ...design(30), family: 'vehicles' }), unitRef);
    expect(
      resolveAssignedConstruction(db, {
        unitRef,
        unitSource: 'custom',
        sourceVersion: 1,
      }),
    ).toBeNull();
    expect(
      leftArm(
        resolved(db, {
          unitRef: `vehicles:${unitRef}`,
          unitSource: 'custom',
          sourceVersion: 1,
        }),
      ),
    ).toBe(30);
  });

  it('returns null for malformed revision bytes without falling back', () => {
    const update = db.prepare(
      'UPDATE unit_versions SET data = ? WHERE unit_id = ? AND version = 1',
    );
    for (const bytes of ['{"armor":', '[1]', 'null']) {
      update.run(bytes, unitRef);
      expect(
        resolveAssignedConstruction(db, {
          unitRef,
          unitSource: 'custom',
          sourceVersion: 1,
        }),
      ).toBeNull();
    }
  });

  it('returns null once the design is deleted', () => {
    expect(getUnitRepository().delete(unitRef).success).toBe(true);
    expect(
      resolveAssignedConstruction(db, {
        unitRef,
        unitSource: 'custom',
        sourceVersion: 1,
      }),
    ).toBeNull();
  });
});

describe('resolveAssignedConstruction — borrowed handle', () => {
  it('reads the provided database, not the shared service', () => {
    resetSQLiteService();
    const db = new Database(':memory:');
    try {
      const initial = MIGRATIONS[0].up;
      if (typeof initial === 'string') db.exec(initial);
      else initial(db);
      const now = '2026-12-12T00:00:00.000Z';
      db.prepare(
        `INSERT INTO custom_units (id, chassis, variant, tonnage, tech_base,
           era, rules_level, data, current_version, created_at, updated_at)
         VALUES ('custom-memory', 'Header', 'H-1', 100, 'x', 'x', 'x', '{}',
           2, ?, ?)`,
      ).run(now, now);
      const insert = db.prepare(
        `INSERT INTO unit_versions (id, unit_id, version, data, saved_at)
         VALUES (?, 'custom-memory', ?, ?, ?)`,
      );
      insert.run('v1', 1, JSON.stringify(design(7)), now);
      insert.run('v2', 2, JSON.stringify(design(8)), now);
      const first = resolved(db, {
        unitRef: 'custom-memory',
        unitSource: 'custom',
        sourceVersion: 1,
      });
      expect(first).toMatchObject({
        id: 'custom-memory',
        chassis: 'Header',
        variant: 'H-1',
      });
      expect(leftArm(first)).toBe(7);
    } finally {
      db.close();
    }
  });
});

describe('resolveAssignedConstruction — built-in designs', () => {
  const db = {} as Database.Database;
  const catalog = getNodeCanonicalUnitService();

  it.each([
    ['atlas-as7-d', 'canonical', undefined],
    ['atlas-as7-d', undefined, undefined],
    ['atlas-as7-d', 'canonical', 1],
    ['atlas-as7-d', 'canonical', 0],
    ['vehicles:ac-2-carrier', 'canonical', undefined],
    ['infantry:aa-jump-infantry-292nd-league-regulars', 'canonical', undefined],
  ])(
    'returns the catalog design for %s (source %p, version %p)',
    (unitRef, unitSource, sourceVersion) => {
      const json = resolveAssignedConstruction(db, {
        unitRef,
        unitSource: unitSource as Assignment['unitSource'],
        sourceVersion,
      });
      expect(json).toBe(JSON.stringify(catalog.getByIdSync(unitRef)));
      expect(JSON.parse(json ?? 'null').id).toBe(unitRef.split(':').pop());
    },
  );

  it.each([
    ['aerospace:ac-2-carrier', 'canonical'],
    ['ac-2-carrier', 'canonical'],
    ['no-such-design', 'canonical'],
    ['atlas-as7-d', 'custom'],
    ['atlas-as7-d', 'bogus'],
    ['custom-anything', 'canonical'],
  ])('returns null for %s with source %p', (unitRef, unitSource) => {
    expect(
      resolveAssignedConstruction(db, {
        unitRef,
        unitSource: unitSource as Assignment['unitSource'],
      }),
    ).toBeNull();
  });
});
