/** @spec openspec/specs/campaign-persistence/spec.md */
import Database from 'better-sqlite3';
import {
  appendFileSync,
  existsSync,
  readFileSync,
  writeFileSync,
  linkSync,
  renameSync,
  symlinkSync,
} from 'node:fs';
import { basename, join } from 'node:path';

import { getSQLiteService } from '@/services/persistence/SQLiteService';

import { BACKUP_FILES_DIR } from '../../files';
import { sealManifest } from '../../sqlite/sqliteCopyManifest';
import { prepareCopies } from '../prepareCopies';
import { makeCopies } from './rehearsalFixture';

let sample: Awaited<ReturnType<typeof makeCopies>>;
beforeEach(async () => {
  sample = await makeCopies();
});
afterEach(() => sample.dispose());

it('proves backup inventories once per attempt, and independently proves both copies', async () => {
  const inventories: string[] = [];
  const prepare = Database.prototype.prepare;
  const observed = jest
    .spyOn(Database.prototype, 'prepare')
    .mockImplementation(function (this: Database.Database, sql: string) {
      if (sql === 'PRAGMA main.integrity_check') inventories.push(this.name);
      return prepare.call(this, sql);
    });
  try {
    const first = await prepareCopies(sample.input);
    await first.check();
    // Copies are verified in a temporary sibling before publication.
    for (const folder of ['stage', 'restore']) {
      const dir = join(first.attempt, folder);
      expect(
        inventories
          .filter((file) => file.startsWith(dir))
          .map((file) => basename(file))
          .sort(),
      ).toEqual(['campaign.db', 'matches.db']);
    }
    const snapshot = join(first.backup.runDir, 'snapshot', 'campaign.db');
    expect(inventories.filter((file) => file === snapshot)).toHaveLength(1);
    const second = await prepareCopies(sample.input);
    expect(second.attempt).not.toBe(first.attempt);
    expect(
      inventories.filter((file) => file === snapshot).length,
    ).toBeGreaterThan(1);
  } finally {
    observed.mockRestore();
  }
});

it('keeps separate, verified originals, staging and independent restore and reuses the backup but never a working copy', async () => {
  const { input, recording } = sample;
  const bytes = () =>
    [input.campaign, input.matches, input.browser, recording].map((file) =>
      readFileSync(file),
    );
  const originals = bytes();
  const first = await prepareCopies(input);
  const second = await prepareCopies(input);
  expect(first.backup).toEqual(second.backup);
  expect(first.attempt).not.toBe(second.attempt);
  expect(first.stage.campaign).not.toBe(first.restored.campaign);
  expect(first.stage.matches).not.toBe(first.restored.matches);
  expect(first.stage.browser).not.toBe(first.restored.browser);
  for (const target of [
    first.stage,
    first.restored,
    second.stage,
    second.restored,
  ]) {
    expect(readFileSync(target.browser!)).toEqual(originals[2]);
    expect(readFileSync(join(target.files!, 'review.jsonl'))).toEqual(
      originals[3],
    );
  }
  expect(await first.check()).toBeUndefined();
  expect(bytes()).toEqual(originals);
  expect(getSQLiteService().isInitialized()).toBe(false);
});

it.each([
  { writersStopped: false },
  { copiesOnly: false },
  { matches: undefined },
  { campaign: ':memory:' },
  { output: 'relative' },
  { extra: true },
])(
  'refuses an implicit store, write access, unknown field or unsafe path %# before creating output',
  async (patch) => {
    const { input } = sample;
    await expect(
      prepareCopies({ ...input, ...patch } as never),
    ).rejects.toThrow();
    expect(existsSync(input.output)).toBe(false);
  },
);

it('refuses output under the supplied copy, duplicated store and aliases without touching a source', async () => {
  const { input, base } = sample;
  await expect(
    prepareCopies({ ...input, output: join(base, 'copies', 'out') }),
  ).rejects.toThrow();
  await expect(
    prepareCopies({ ...input, matches: input.campaign }),
  ).rejects.toThrow();
  const alias = join(base, 'copies', 'alias.json');
  linkSync(input.browser, alias);
  await expect(prepareCopies({ ...input, browser: alias })).rejects.toThrow();
  expect(existsSync(input.output)).toBe(false);
});

it('refuses files omitted from an inventory', async () => {
  const { input } = sample;
  writeFileSync(join(input.files.root, 'not-listed.txt'), 'no');
  await expect(prepareCopies(input)).rejects.toThrow(/inventory|unlisted/i);
  expect(existsSync(input.output)).toBe(false);
});

it.each(['backup', 'stage', 'restore'] as const)(
  'rejects an unlisted file added to the %s after capture',
  async (target) => {
    const run = await prepareCopies(sample.input);
    const root =
      target === 'backup'
        ? join(run.backup.files!, BACKUP_FILES_DIR)
        : target === 'stage'
          ? run.stage.files!
          : run.restored.files!;
    writeFileSync(join(root, 'unreported.jsonl'), 'extra');
    await expect(run.check()).rejects.toThrow(/unlisted|inventory/i);
  },
);

it('rechecks the content and identity of every listed backup file', async () => {
  const run = await prepareCopies(sample.input);
  const file = join(run.backup.files!, BACKUP_FILES_DIR, 'review.jsonl');
  const bytes = readFileSync(file);
  appendFileSync(file, ' ');
  await expect(run.check()).rejects.toThrow(/file backup/i);
  writeFileSync(file, bytes);
  linkSync(file, join(sample.base, 'other-recording'));
  await expect(run.check()).rejects.toThrow(/file backup|link/i);
});

it.each([
  'manifest.json',
  'snapshot/campaign.db',
  'inventory/matches.keys.json',
  'originals/campaign/company.db',
])(
  'refuses a second hard link to a verified %s even if its bytes still agree',
  async (relative) => {
    const run = await prepareCopies(sample.input);
    linkSync(join(run.backup.runDir, relative), join(sample.base, 'alias'));
    await expect(run.check()).rejects.toThrow(/backup|link/i);
    await expect(prepareCopies(sample.input)).rejects.toThrow(
      /verification|link/i,
    );
  },
);

it('refuses a backup directory redirected through a junction', async () => {
  const run = await prepareCopies(sample.input);
  const destination = join(sample.base, 'elsewhere');
  renameSync(run.backup.runDir, destination);
  symlinkSync(destination, run.backup.runDir, 'junction');
  await expect(run.check()).rejects.toThrow(/backup|link/i);
});

it('refuses a resealed backup that no longer accounts for the supplied originals on retry', async () => {
  const run = await prepareCopies(sample.input);
  const file = join(run.backup.runDir, 'manifest.json');
  const { manifestHash, ...body } = JSON.parse(readFileSync(file, 'utf8'));
  expect(manifestHash).toBe(run.backup.expectedRunHash);
  body.databases[0].originals = [];
  writeFileSync(file, JSON.stringify(sealManifest(body)));
  await expect(prepareCopies(sample.input)).rejects.toThrow(
    /original|verification/i,
  );
});

it.each(['-wal', '-journal', '-shm'])(
  'refuses an unexpected %s before opening a snapshot or writable stage',
  async (suffix) => {
    const run = await prepareCopies(sample.input);
    const sidecar = run.stage.campaign + suffix;
    writeFileSync(sidecar, 'foreign data');
    expect(() => run.convert()).toThrow(/sidecar/i);
    expect(readFileSync(sidecar, 'utf8')).toBe('foreign data');
    await expect(run.check()).rejects.toThrow(/sidecar/i);
    const another = await prepareCopies(sample.input);
    writeFileSync(
      join(another.backup.runDir, 'snapshot', 'campaign.db') + suffix,
      'foreign data',
    );
    await expect(another.check()).rejects.toThrow(/backup|sidecar/i);
  },
);

it.each([
  'campaign',
  'matches',
  'browser',
  'files',
  'wal',
  'backup',
  'restored',
] as const)('notices %s changes before certification', async (key) => {
  const { input, recording } = sample;
  const run = await prepareCopies(input);
  const target = {
    ...input,
    files: recording,
    wal: input.campaign + '-wal',
    backup: run.backup.browser!,
    restored: run.restored.browser!,
  }[key];
  appendFileSync(target, 'changed');
  await expect(run.check()).rejects.toThrow();
});

it('refuses an edited browser snapshot before starting a backup', async () => {
  const { input } = sample;
  const snapshot = JSON.parse(readFileSync(input.browser, 'utf8'));
  snapshot.proof = 'changed';
  writeFileSync(input.browser, JSON.stringify(snapshot));
  await expect(prepareCopies(input)).rejects.toThrow(/browser|proof/i);
  expect(existsSync(input.output)).toBe(false);
});

it('accepts explicit absence, checks for live service handles and protects a damaged backup on retry', async () => {
  const { input } = sample;
  const single = { ...input, browser: null, matches: null, files: null };
  getSQLiteService({ path: input.campaign }).initialize();
  await expect(prepareCopies(single)).rejects.toThrow(/open|offline/i);
  expect(getSQLiteService().getDatabase().open).toBe(true);
  const { closeArchive } =
    await import('../../campaign/__tests__/campaignArchiveFixture');
  closeArchive();
  const run = await prepareCopies(single);
  expect(run.stage.matches).toBeNull();
  expect(run.stage.files).toBeNull();
  expect(run.stage.browser).toBeNull();
  const manifest = join(run.backup.runDir, 'manifest.json');
  appendFileSync(manifest, 'changed');
  await expect(prepareCopies(single)).rejects.toThrow();
  expect(readFileSync(manifest, 'utf8').endsWith('changed')).toBe(true);
});
