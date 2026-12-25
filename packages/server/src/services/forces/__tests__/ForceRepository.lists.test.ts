const mockCalculateUnitBV = jest.fn();

jest.mock('@/utils/construction/bvAdapter', () => {
  const actual = jest.requireActual<
    typeof import('@/utils/construction/bvAdapter')
  >('@/utils/construction/bvAdapter');
  return {
    ...actual,
    calculateUnitBV: (source: unknown) => {
      mockCalculateUnitBV();
      return actual.calculateUnitBV(source);
    },
  };
});

import Database from 'better-sqlite3';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import {
  getEncounterRepository,
  resetEncounterRepository,
} from '@/services/encounter/EncounterRepository';
import {
  getEncounterService,
  resetEncounterService,
} from '@/services/encounter/EncounterService';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import { getNodeCanonicalUnitService } from '@/services/units/NodeCanonicalUnitService';
import { getUnitRepository } from '@/services/units/UnitRepository';
import { getVersionRepository } from '@/services/units/VersionRepository';
import { ForceType, type IForce } from '@/types/force';

import atlas from '../../../../../../public/data/units/battlemechs/2-star-league/standard/Atlas AS7-D.json';
import { getForceRepository, resetForceRepository } from '../ForceRepository';
import { installNodeCanonicalUnitStatsResolver } from '../ForceRepository.helpers.server';

/** More different units than the 128 values the cache used to hold. */
const DESIGNS = 140;

let dir: string;
let file: string;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'force-lists-'));
  file = path.join(dir, 'test.db');
  resetSQLiteService();
  getSQLiteService({ path: file }).initialize();
  resetForceRepository();
  resetEncounterRepository();
  resetEncounterService();
  installNodeCanonicalUnitStatsResolver();
  getForceRepository().initialize();
  getEncounterRepository().initialize();
  mockCalculateUnitBV.mockClear();
});

afterEach(() => {
  jest.restoreAllMocks();
  resetEncounterService();
  resetEncounterRepository();
  resetForceRepository();
  resetSQLiteService();
  fs.rmSync(dir, { recursive: true, force: true });
});

function design(variant: string, armor = 47) {
  const allocation = {
    ...atlas.armor.allocation,
    CENTER_TORSO: { front: armor, rear: 14 },
  };
  return {
    ...atlas,
    id: `design-${variant}`,
    model: variant,
    armor: { ...atlas.armor, allocation },
  };
}

function save(variant: string, armor?: number): string {
  const saved = getUnitRepository().create({
    chassis: 'Atlas',
    variant,
    data: design(variant, armor),
  });
  if (!saved.success) throw new Error(saved.error.message);
  return saved.data.id;
}

function forceOf(unitIds: readonly string[]): IForce {
  const repo = getForceRepository();
  const { id } = repo.createForce(
    { name: `Force ${unitIds[0]}`, forceType: ForceType.Lance },
    unitIds.length,
  );
  repo.getForceById(id!)!.assignments.forEach((slot, i) => {
    repo.updateAssignment(slot.id, { unitId: unitIds[i] });
  });
  return repo.getForceById(id!)!;
}

/** Counts the statements run on the shared connection from now on. */
function countReads(): { total: number; designs: number } {
  const reads = { total: 0, designs: 0 };
  const db = getSQLiteService().getDatabase();
  const prepare = db.prepare.bind(db);
  jest.spyOn(db, 'prepare').mockImplementation(((sql: string) => {
    const statement = prepare(sql);
    for (const method of ['get', 'all'] as const) {
      const run = statement[method].bind(statement) as (
        ...args: unknown[]
      ) => unknown;
      statement[method] = ((...args: unknown[]) => {
        reads.total += 1;
        if (sql.includes('custom_units')) reads.designs += 1;
        return run(...args);
      }) as never;
    }
    return statement;
  }) as typeof db.prepare);
  return reads;
}

it('works out each different unit once, and again only after a change', () => {
  const infantry = getNodeCanonicalUnitService().getByIdSync(
    'infantry:aa-jump-infantry-292nd-league-regulars',
  )!;
  const insert = getSQLiteService()
    .getDatabase()
    .prepare(
      `INSERT INTO custom_units (id, chassis, variant, tonnage, tech_base, era,
       rules_level, unit_type, data, current_version, created_at, updated_at)
     VALUES (?, 'Squad', ?, 0, 'INNER_SPHERE', 'x', 'STANDARD', 'Infantry', ?, 1, 'x', 'x')`,
    );
  const ids = Array.from({ length: DESIGNS }, (_, i) => {
    insert.run(`squad-${i}`, i, JSON.stringify({ ...infantry, id: `s-${i}` }));
    return `infantry:squad-${i}`;
  });
  forceOf([...ids, 'hunchback-hbk-4g']);
  forceOf([...ids, 'hunchback-hbk-4g']);

  const first = getForceRepository().getAllForces();
  mockCalculateUnitBV.mockClear();
  const reads = countReads();

  expect(getForceRepository().getAllForces()).toEqual(first);
  expect(first[0]!.stats.totalBV).toBe(DESIGNS * 98 + 1041);
  expect(mockCalculateUnitBV).not.toHaveBeenCalled();
  expect(reads.designs).toBe(1);
});

it('reads each force once for an encounter list', () => {
  const forces = [1, 2, 3].map((n) =>
    forceOf([save(`A${n}`, 40 + n), 'hunchback-hbk-4g']),
  );
  const encounters = getEncounterService();
  const add = (count: number) => {
    for (let i = 0; i < count; i++) {
      const { id } = encounters.createEncounter({ name: `Encounter ${i}` });
      encounters.setPlayerForce(id!, forces[i % 3]!.id);
      encounters.setOpponentForce(id!, forces[(i + 1) % 3]!.id);
    }
  };
  const readsOfList = () => {
    const reads = countReads();
    const list = encounters.getAllEncounters();
    jest.restoreAllMocks();
    return { list, reads };
  };
  add(3);
  const few = readsOfList();
  add(20);
  const many = readsOfList();

  expect(many.list).toHaveLength(23);
  expect(many.reads).toEqual(few.reads);
  for (const encounter of many.list) {
    // One encounter still takes its own reads: both ways must agree.
    expect(encounter).toEqual(encounters.getEncounter(encounter.id));
    const { playerForce } = encounter;
    const force = forces.find(({ id }) => id === playerForce?.forceId)!;
    expect(playerForce).toEqual({
      forceId: force.id,
      forceName: force.name,
      totalBV: force.stats.totalBV,
      unitCount: 2,
    });
  }
});

it('shows the new value of a design at once, whoever wrote it', () => {
  const id = save('B', 47);
  forceOf([id, 'hunchback-hbk-4g']);
  const total = () => getForceRepository().getAllForces()[0]!.stats.totalBV;
  const original = total();

  const units = getUnitRepository();
  expect(units.update(id, { data: design('B', 1) }).success).toBe(true);
  const thin = total();
  expect(thin).toBeLessThan(original);

  expect(getVersionRepository().revert(id, 1).success).toBe(true);
  expect(total()).toBe(original);

  // Another server process on the same file, which leaves the version alone.
  const other = new Database(file);
  try {
    const write = other.prepare(
      'UPDATE custom_units SET data = ?, tonnage = ? WHERE id = ?',
    );
    write.run(JSON.stringify(design('B', 1)), 95, id);
    expect(total()).toBe(thin);
    expect(getForceRepository().getAllForces()[0]!.stats.totalTonnage).toBe(
      145,
    );
    write.run(JSON.stringify(design('B', 47)), 100, id);
    expect(total()).toBe(original);

    write.run('{', 100, id);
    expect(total).toThrow(`Cannot calculate BV for saved unit ${id}`);
    write.run(JSON.stringify(design('B', 47)), -1, id);
    expect(total).toThrow(
      `Cannot calculate BV for saved unit ${id}: Invalid tonnage for unit ${id}: -1`,
    );
    write.run(JSON.stringify(design('B', 47)), 100, id);
    expect(total()).toBe(original);
  } finally {
    other.close();
  }

  expect(units.delete(id).success).toBe(true);
  const [force] = getForceRepository().getAllForces();
  expect(force!.stats.complete).toBe(false);
  expect(force!.stats.missingUnits).toEqual([{ family: 'battlemechs', id }]);
});

it('keeps slots and child forces with their own force and in order', () => {
  const parent = forceOf(['hunchback-hbk-4g', 'atlas-as7-d']);
  const children = ['locust-lct-1v', 'atlas-as7-d'].map((unit) => {
    const child = forceOf([unit]);
    getForceRepository().updateForce(child.id, { parentId: parent.id });
    return child.id;
  });
  const listed = getForceRepository().getAllForces();
  for (const force of listed) {
    expect(force).toEqual(getForceRepository().getForceById(force.id));
  }
  const inList = listed.find(({ id }) => id === parent.id)!;
  expect(inList.childIds).toEqual(children);
  expect(inList.assignments.map(({ slot, unitId }) => [slot, unitId])).toEqual([
    [1, 'hunchback-hbk-4g'],
    [2, 'atlas-as7-d'],
  ]);
});

it('asks the database nothing when no force or unit is named', () => {
  const prepare = jest.spyOn(getSQLiteService().getDatabase(), 'prepare');

  expect(getForceRepository().getForcesByIds([])).toEqual(new Map());
  expect(prepare).not.toHaveBeenCalled();
  prepare.mockRestore();

  const { id } = getForceRepository().createForce({
    name: 'Empty',
    forceType: ForceType.Lance,
  });
  const reads = countReads();
  expect(getForceRepository().getForceById(id!)!.stats.totalBV).toBe(0);
  expect(reads.designs).toBe(0);
});
