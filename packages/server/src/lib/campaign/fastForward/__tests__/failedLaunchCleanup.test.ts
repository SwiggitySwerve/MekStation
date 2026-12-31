/** Only a failed attempt may release its own records, once, even across visits. */
import { getEncounterService } from '@/services/encounter/EncounterService';
import { writeEncounterStatus } from '@/services/encounter/encounterStatusWrite';
import { getForceRepository } from '@/services/forces/ForceRepository';
import { getSQLiteService } from '@/services/persistence/SQLiteService';
import { EncounterStatus } from '@/types/encounter';
import { ForceType } from '@/types/force';
import { generateUUID, newRecordId } from '@/utils/uuid';

import {
  createInProcessApiFetch,
  initializeInProcessApiDatabase,
} from '../inProcessApiRouter';

const api = createInProcessApiFetch();
const forces = () => getForceRepository();
beforeAll(() => {
  initializeInProcessApiDatabase();
  // An installation that has already made provisional records before this update.
  getSQLiteService().getDatabase().exec(`CREATE TABLE provisional_records (
    id TEXT PRIMARY KEY, kind TEXT NOT NULL, digest TEXT NOT NULL, noted_at INTEGER NOT NULL
  )`);
});

const create = (attemptId: string | undefined, id: string) =>
  api('/api/forces', {
    method: 'POST',
    body: JSON.stringify({
      name: 'Gray Dawn',
      id,
      forceType: ForceType.Lance,
      provisional: true,
      attemptId,
    }),
  });
const discard = (body: object) =>
  api('/api/forces', { method: 'DELETE', body: JSON.stringify(body) });

it('lets an old page withdraw its own unscoped records after the upgrade', async () => {
  const id = newRecordId('force');
  expect((await create(undefined, id)).ok).toBe(true);
  expect(forces().exists(id)).toBe(true);
  expect((await discard({ ids: [id] })).ok).toBe(true);
  expect(forces().exists(id)).toBe(false);
});

it('refuses malformed or ambiguous requests without storing or losing a force', async () => {
  const id = newRecordId('force');
  const attemptId = generateUUID();
  expect((await create('broken', id)).status).toBe(400);
  expect(forces().exists(id)).toBe(false);
  expect((await create(attemptId, id)).ok).toBe(true);
  expect((await discard({ attemptId: null, ids: [id] })).status).toBe(400);
  expect((await discard({ attemptId, ids: [id] })).status).toBe(400);
  expect(forces().exists(id)).toBe(true);
});

it('can retry the whole withdrawal when SQLite refused a deletion', async () => {
  const id = newRecordId('force');
  const attemptId = generateUUID();
  expect((await create(attemptId, id)).ok).toBe(true);
  const db = getSQLiteService().getDatabase();
  db.exec(`CREATE TRIGGER refuse_cleanup BEFORE DELETE ON forces
           BEGIN SELECT RAISE(ABORT, 'busy'); END`);
  try {
    expect((await discard({ attemptId })).status).toBe(500);
    expect(forces().exists(id)).toBe(true);
  } finally {
    db.exec('DROP TRIGGER refuse_cleanup');
  }
  expect((await discard({ attemptId })).ok).toBe(true);
  expect(forces().exists(id)).toBe(false);
});

it('requires the matching attempt even when an old page asks by force id', async () => {
  const id = newRecordId('force');
  const attemptId = generateUUID();
  expect((await create(attemptId, id)).ok).toBe(true);
  const kept = forces().getForceById(id);
  expect(kept).not.toBeNull();
  expect((await discard({ attemptId: generateUUID() })).ok).toBe(false);
  expect((await discard({ ids: [id] })).ok).toBe(true);
  expect(forces().getForceById(id)).toEqual(kept);
  expect(await (await discard({ attemptId })).json()).toEqual({
    success: true,
    attemptId,
  });
  expect(forces().exists(id)).toBe(false);
});

it('keeps a force another window played even if the finished encounter was deleted', async () => {
  const force = newRecordId('force');
  const attemptId = generateUUID();
  const encounters = getEncounterService();
  const { id } = encounters.createEncounter({ name: 'Bridgehead' });
  expect((await create(attemptId, force)).ok).toBe(true);
  expect(encounters.setPlayerForce(id!, force).success).toBe(true);
  writeEncounterStatus(
    getSQLiteService().getDatabase(),
    id!,
    EncounterStatus.Completed,
    'game-1',
  );
  expect(encounters.deleteEncounter(id!).success).toBe(true);
  expect((await discard({ attemptId })).ok).toBe(true);
  expect(forces().exists(force)).toBe(true);
});

it('cannot take back a newer provisional force under the same id', async () => {
  const id = newRecordId('force');
  const first = generateUUID();
  const second = generateUUID();
  expect((await create(first, id)).ok).toBe(true);
  expect(forces().deleteForce(id).success).toBe(true);
  expect((await create(second, id)).ok).toBe(true);
  const replacement = forces().getForceById(id);
  expect((await discard({ attemptId: first })).ok).toBe(true);
  expect(forces().getForceById(id)).toEqual(replacement);
  expect((await discard({ attemptId: second })).ok).toBe(true);
  expect(forces().exists(id)).toBe(false);
});

it('does not judge a kept force again after a lost reply in another window', async () => {
  const id = newRecordId('force');
  const attemptId = generateUUID();
  expect((await create(attemptId, id)).ok).toBe(true);
  const db = getSQLiteService().getDatabase();
  db.exec('CREATE TABLE other_campaign (force_id TEXT)');
  try {
    db.prepare('INSERT INTO other_campaign VALUES (?)').run(id);
    expect((await discard({ attemptId })).ok).toBe(true);
    expect(forces().exists(id)).toBe(true);
    db.exec('DELETE FROM other_campaign');
    expect((await discard({ attemptId })).ok).toBe(true);
    expect(forces().exists(id)).toBe(true);
  } finally {
    db.exec('DROP TABLE other_campaign');
  }
});

it('keeps a replacement encounter even when every row value is identical', async () => {
  const id = newRecordId('encounter');
  const attemptId = generateUUID();
  const body = { id, name: 'Bridgehead' };
  const encounters = getEncounterService();
  jest.useFakeTimers();
  try {
    const save = (extra: object) =>
      api('/api/encounters', {
        method: 'POST',
        body: JSON.stringify({ ...body, ...extra }),
      });
    expect((await save({ provisional: true, attemptId })).ok).toBe(true);
    const initial = encounters.getEncounter(id);
    expect(initial).not.toBeNull();
    expect(encounters.deleteEncounter(id).success).toBe(true);
    expect((await save({})).ok).toBe(true);
    expect(encounters.getEncounter(id)).toEqual(initial);
    expect((await discard({ attemptId })).ok).toBe(true);
    expect(encounters.getEncounter(id)).toEqual(initial);
  } finally {
    jest.useRealTimers();
  }
});

it('refuses a late create even when the first request had not reached the server', async () => {
  const attemptId = generateUUID();
  const id = newRecordId('force');
  expect((await discard({ attemptId })).status).toBe(404);
  const now = jest
    .spyOn(Date, 'now')
    .mockReturnValue(Date.now() + 2 * 86_400_000);
  try {
    expect((await create(generateUUID(), newRecordId('force'))).ok).toBe(true);
    expect((await create(attemptId, id)).ok).toBe(false);
    expect(forces().exists(id)).toBe(false);
  } finally {
    now.mockRestore();
  }
});
