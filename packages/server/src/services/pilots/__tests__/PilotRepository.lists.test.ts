import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import { PilotStatus, PilotType } from '@/types/pilot';

import { getPilotRepository, resetPilotRepository } from '../PilotRepository';

let dir: string;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pilot-lists-'));
  resetSQLiteService();
  resetPilotRepository();
  getSQLiteService({ path: path.join(dir, 'test.db') }).initialize();
});

afterEach(() => {
  jest.restoreAllMocks();
  resetPilotRepository();
  resetSQLiteService();
  fs.rmSync(dir, { recursive: true, force: true });
});

function addPilot(name: string, type = PilotType.Persistent): string {
  const { id } = getPilotRepository().create({
    identity: { name },
    type,
    skills: { gunnery: 4, piloting: 5 },
  });
  return id!;
}

/** Row ids run against the insertion order, so sorting by them is caught. */
let rowNumber = 1000;
const rowId = () => `row-${rowNumber--}`;

function addKill(pilotId: string, target: string, date: string): void {
  getSQLiteService()
    .getDatabase()
    .prepare(`INSERT INTO pilot_kills VALUES (?, ?, ?, ?, 'PPC', ?, 'game')`)
    .run(rowId(), pilotId, target, target, date);
}

function addMission(pilotId: string, name: string, date: string): void {
  getSQLiteService()
    .getDatabase()
    .prepare(
      `INSERT INTO pilot_missions VALUES (?, ?, 'game', ?, ?, 'victory', 5, 1)`,
    )
    .run(rowId(), pilotId, name, date);
}

function addAbility(pilotId: string, ability: string): void {
  getSQLiteService()
    .getDatabase()
    .prepare(
      `INSERT INTO pilot_abilities (id, pilot_id, ability_id, acquired_date)
       VALUES (?, ?, ?, '3025')`,
    )
    .run(rowId(), pilotId, ability);
}

/** Counts the statements run on the shared connection from now on. */
function countReads(): { total: number } {
  const reads = { total: 0 };
  const db = getSQLiteService().getDatabase();
  const prepare = db.prepare.bind(db);
  jest.spyOn(db, 'prepare').mockImplementation(((sql: string) => {
    const statement = prepare(sql);
    for (const method of ['get', 'all', 'iterate'] as const) {
      const run = statement[method].bind(statement) as (
        ...args: unknown[]
      ) => unknown;
      statement[method] = ((...args: unknown[]) => {
        reads.total += 1;
        return run(...args);
      }) as never;
    }
    return statement;
  }) as typeof db.prepare);
  return reads;
}

it('reads a list with the same number of queries for any number of pilots', () => {
  const repository = getPilotRepository();
  const add = (count: number) => {
    for (let i = 0; i < count; i++) {
      const id = addPilot(`Pilot ${i}`);
      addAbility(id, 'dodge');
      addKill(id, 'Locust', '3025-01-01');
      addMission(id, 'Raid', '3025-01-01');
    }
  };
  add(2);
  const reads = countReads();
  const readsOf = (list: () => unknown) => {
    reads.total = 0;
    list();
    return reads.total;
  };
  const all = readsOf(() => repository.list());
  const active = readsOf(() => repository.listByStatus(PilotStatus.Active));
  add(10);

  expect(repository.list()).toHaveLength(12);
  expect(readsOf(() => repository.list())).toBe(all);
  expect(readsOf(() => repository.listByStatus(PilotStatus.Active))).toBe(
    active,
  );
});

it('lists abilities and totals without histories, which a single pilot keeps', () => {
  const repository = getPilotRepository();
  const [ann, bob, statblock] = [
    addPilot('Ann'),
    addPilot('Bob'),
    addPilot('Cid', PilotType.Statblock),
  ];
  addPilot('Dee');
  repository.update(bob, { status: PilotStatus.Retired });
  for (const [ability, pilots] of [
    ['weapon-specialist', [bob, ann]],
    ['dodge', [ann, statblock]],
    ['marksman', [ann, bob]],
  ] as const)
    for (const id of pilots) addAbility(id, ability);
  for (const add of [addKill, addMission]) {
    add(ann, 'tie 1', '3025-02-01');
    add(bob, 'bob', '3025-04-01');
    add(ann, 'newest', '3025-03-01');
    add(ann, 'tie 2', '3025-02-01');
  }
  addMission(ann, 'latest', '3024-01-01');
  getSQLiteService()
    .getDatabase()
    .prepare(
      `UPDATE pilots SET missions_completed = 1, victories = 1, xp = 7,
         total_xp_earned = 7 WHERE id = ?`,
    )
    .run(ann);

  const list = repository.list();
  expect(
    list.map(({ name, abilities }) => [
      name,
      abilities.map(({ abilityId }) => abilityId),
    ]),
  ).toEqual([
    ['Ann', ['weapon-specialist', 'dodge', 'marksman']],
    ['Bob', ['weapon-specialist', 'marksman']],
    ['Cid', ['dodge']],
    ['Dee', []],
  ]);
  expect(list[0]!.career).toEqual({
    missionsCompleted: 1,
    victories: 1,
    defeats: 0,
    draws: 0,
    totalKills: 0,
    xp: 7,
    totalXpEarned: 7,
    rank: 'MechWarrior',
  });
  expect(list[2]!.career).toBeUndefined();
  expect(repository.listByStatus(PilotStatus.Active)).toEqual(
    list.filter(({ name }) => name !== 'Bob'),
  );

  const { career, ...single } = repository.getById(ann)!;
  const { killRecords, missionHistory, ...totals } = career!;
  expect({ ...single, career: totals }).toEqual(list[0]);
  expect(killRecords.map(({ targetName }) => targetName)).toEqual([
    'newest',
    'tie 1',
    'tie 2',
  ]);
  expect(missionHistory.map(({ missionName }) => missionName)).toEqual([
    'newest',
    'tie 1',
    'tie 2',
    'latest',
  ]);
});
