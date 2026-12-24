/**
 * Copy-only file cutover adapter over synthetic trees in a fresh temp
 * directory: inventory of exact bytes and recognized shapes, replay-index
 * links, fail-closed path, alias, link, missing and shape rules, verified
 * backup and repeatable restore.
 *
 * @see packages/server/src/services/persistence/cutover/RULES.md (Phase 5)
 */
import { createHash } from 'node:crypto';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import type {
  IFileCutoverFailure,
  IFileRecordRequest,
} from '@/services/persistence/cutover/files';

import {
  BACKUP_FILES_DIR,
  BACKUP_RECEIPT_NAME,
  FileCutoverFailureCode,
  FileRecordKind,
  backupFiles,
  inventoryFiles,
  reconcileInventories,
  restoreFiles,
} from '@/services/persistence/cutover/files';

const Code = FileCutoverFailureCode;
const Kind = FileRecordKind;

let scratch: string;

beforeEach(async () => {
  scratch = await fs.mkdtemp(path.join(os.tmpdir(), 'mek-file-cutover-'));
});

afterEach(async () => {
  await fs.rm(scratch, { recursive: true, force: true });
});

function event(gameId: string, sequence: number, type: string) {
  return {
    id: `${gameId}-e${sequence}`,
    gameId,
    sequence,
    timestamp: '2026-12-14T00:00:00.000Z',
    type,
    turn: sequence,
    phase: 'initiative',
    payload: { note: 'Ünïcode ✓', value: -0 },
  };
}

function ndjson(gameId: string, count: number, trailingNewline = false) {
  const lines = Array.from({ length: count }, (_, index) =>
    JSON.stringify(
      event(gameId, index, index === 0 ? 'game_created' : 'turn_started'),
    ),
  );
  return lines.join('\n') + (trailingNewline ? '\n' : '');
}

function bundle(version: string, extra: Record<string, unknown> = {}) {
  return JSON.stringify(
    {
      metadata: {
        version,
        contentType: 'unit',
        itemCount: 1,
        author: {
          displayName: 'Synthetic',
          publicKey: 'cHVi',
          friendCode: 'X',
        },
        createdAt: '2026-12-14T00:00:00.000Z',
        appVersion: '0.0.0-test',
      },
      payload: '[{"id":"u1"}]',
      signature: 'c2ln',
      ...extra,
    },
    null,
    2,
  );
}

const SNAPSHOT = JSON.stringify(
  {
    seed: 42,
    config: { mapRadius: 5 },
    events: [event('snap', 0, 'game_created')],
    violations: [{ invariant: 'x' }],
    timestamp: '2026-12-14T00:00:00.000Z',
  },
  null,
  2,
);

const INDEX = JSON.stringify([
  { id: 'sim-1', replaySource: 'swarm', path: 'swarm/sim-1.jsonl' },
  { id: 'quick-9', replaySource: 'quick', path: 'quick/quick-9.jsonl' },
]);

/** The standard synthetic tree: contents keyed by relative path. */
const TREE: Record<string, string> = {
  'simulation-reports/replay-index.json': INDEX,
  'simulation-reports/swarm/sim-1.jsonl': ndjson('sim-1', 3),
  'simulation-reports/quick/quick-9.jsonl': ndjson('quick-9', 2, true),
  'simulation-reports/games/2026-05-01T10-00-00-000Z/sim-77.jsonl': ndjson(
    'sim-77',
    1,
  ),
  'simulation-reports/swarm/empty.jsonl': '',
  'snapshots/42_2026-12-14T00-00-00-000Z.json': SNAPSHOT,
  'exports/lance.mekbundle': bundle('1.0.0'),
  'exports/older.mekbundle': bundle('0.9.0'),
};

const REQUESTS: IFileRecordRequest[] = [
  { path: 'simulation-reports/replay-index.json', kind: Kind.ReplayIndex },
  { path: 'simulation-reports/swarm/sim-1.jsonl', kind: Kind.ReplayLog },
  { path: 'simulation-reports/quick/quick-9.jsonl', kind: Kind.ReplayLog },
  {
    path: 'simulation-reports/games/2026-05-01T10-00-00-000Z/sim-77.jsonl',
    kind: Kind.ReplayLog,
  },
  { path: 'simulation-reports/swarm/empty.jsonl', kind: Kind.ReplayLog },
  {
    path: 'snapshots/42_2026-12-14T00-00-00-000Z.json',
    kind: Kind.SimulationSnapshot,
  },
  { path: 'exports/lance.mekbundle', kind: Kind.VaultBundle },
  { path: 'exports/older.mekbundle', kind: Kind.VaultBundle },
];

async function writeTree(root: string, tree: Record<string, string | Buffer>) {
  for (const [relative, contents] of Object.entries(tree)) {
    const target = path.join(root, ...relative.split('/'));
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, contents);
  }
}

async function makeRoot(
  name: string,
  tree: Record<string, string | Buffer> = TREE,
) {
  const root = path.join(scratch, name);
  await fs.mkdir(root, { recursive: true });
  await writeTree(root, tree);
  return root;
}

const sha = (data: string | Buffer) =>
  createHash('sha256').update(data).digest('hex');

async function readAt(root: string, relative: string): Promise<Buffer> {
  return fs.readFile(path.join(root, ...relative.split('/')));
}

async function exists(target: string): Promise<boolean> {
  return fs.lstat(target).then(
    () => true,
    () => false,
  );
}

function codes(result: {
  ok: boolean;
  failures?: readonly IFileCutoverFailure[];
}) {
  if (result.ok) throw new Error('expected failure');
  return result.failures!.map((failure) => [failure.code, failure.path]);
}

describe('inventoryFiles', () => {
  it('records exact bytes, recognized shapes and index links for every kind', async () => {
    const root = await makeRoot('src');
    const result = await inventoryFiles(root, REQUESTS);
    if (!result.ok) throw new Error(JSON.stringify(result.failures));

    const paths = result.inventory.records.map((record) => record.path);
    expect(paths).toEqual([...paths].sort());
    expect(paths).toHaveLength(REQUESTS.length);
    for (const record of result.inventory.records) {
      expect(record.sha256).toBe(sha(TREE[record.path]));
      expect(record.size).toBe(Buffer.byteLength(TREE[record.path]));
    }
    const byPath = new Map(
      result.inventory.records.map((r) => [r.path, r.summary]),
    );
    expect(byPath.get('simulation-reports/replay-index.json')).toEqual({
      kind: Kind.ReplayIndex,
      entryCount: 2,
      linkedPaths: [
        'simulation-reports/swarm/sim-1.jsonl',
        'simulation-reports/quick/quick-9.jsonl',
      ],
    });
    expect(byPath.get('simulation-reports/quick/quick-9.jsonl')).toEqual({
      kind: Kind.ReplayLog,
      eventCount: 2,
      gameIds: ['quick-9'],
    });
    expect(byPath.get('simulation-reports/swarm/empty.jsonl')).toMatchObject({
      eventCount: 0,
    });
    expect(byPath.get('snapshots/42_2026-12-14T00-00-00-000Z.json')).toEqual({
      kind: Kind.SimulationSnapshot,
      seed: 42,
      eventCount: 1,
      violationCount: 1,
    });
    expect(byPath.get('exports/older.mekbundle')).toMatchObject({
      bundleVersion: '0.9.0',
      versionCompatible: false,
    });
    expect(byPath.get('exports/lance.mekbundle')).toMatchObject({
      versionCompatible: true,
    });
    expect(result.inventory.unindexedReplayLogs).toEqual([
      'simulation-reports/games/2026-05-01T10-00-00-000Z/sim-77.jsonl',
      'simulation-reports/swarm/empty.jsonl',
    ]);
  });

  it.each([
    ['../outside.jsonl', Code.PathEscape],
    ['a/../b.jsonl', Code.PathEscape],
    ['/abs.jsonl', Code.PathEscape],
    ['C:/abs.jsonl', Code.PathEscape],
    ['dir\\x.jsonl', Code.InvalidPath],
    ['x.jsonl:stream', Code.InvalidPath],
    ['dir./x.jsonl', Code.InvalidPath],
    ['x.jsonl ', Code.InvalidPath],
    ['con/x.jsonl', Code.InvalidPath],
    ['a//x.jsonl', Code.InvalidPath],
    ['./x.jsonl', Code.InvalidPath],
    ['cafe\u0301.jsonl', Code.InvalidPath],
  ])('rejects unsafe path %j', async (unsafe, code) => {
    const root = await makeRoot('src');
    const result = await inventoryFiles(root, [
      { path: unsafe, kind: Kind.ReplayLog },
    ]);
    expect(codes(result)).toEqual([[code, unsafe]]);
  });

  it('rejects two requests that name one file by case', async () => {
    const root = await makeRoot('src');
    const result = await inventoryFiles(root, [
      { path: 'exports/lance.mekbundle', kind: Kind.VaultBundle },
      { path: 'exports/LANCE.mekbundle', kind: Kind.VaultBundle },
    ]);
    expect(codes(result)).toEqual([[Code.Alias, 'exports/LANCE.mekbundle']]);
  });

  it('rejects case and Unicode aliases before touching the filesystem', async () => {
    // Distinct on a case-sensitive source, one file on a case-insensitive
    // restore target, so the rule must not depend on the source host.
    const root = await makeRoot('src', {});
    const result = await inventoryFiles(root, [
      { path: 'absent/Sim-1.jsonl', kind: Kind.ReplayLog },
      { path: 'absent/sim-1.jsonl', kind: Kind.ReplayLog },
      { path: 'absent/sim-1.jsonl', kind: Kind.ReplayLog },
    ]);
    if (result.ok) throw new Error('expected failure');
    expect(result.failures).toEqual([
      {
        code: Code.Alias,
        path: 'absent/sim-1.jsonl',
        detail: 'names the same file as absent/Sim-1.jsonl',
      },
      {
        code: Code.Alias,
        path: 'absent/sim-1.jsonl',
        detail: 'names the same file as absent/Sim-1.jsonl',
      },
    ]);
  });

  it('rejects a missing file', async () => {
    const root = await makeRoot('src');
    const result = await inventoryFiles(root, [
      { path: 'simulation-reports/swarm/gone.jsonl', kind: Kind.ReplayLog },
    ]);
    expect(codes(result)).toEqual([
      [Code.Missing, 'simulation-reports/swarm/gone.jsonl'],
    ]);
  });

  it.each([
    ['bad.jsonl', Kind.ReplayLog, `${ndjson('g', 1)}\n\n`],
    ['bad.jsonl', Kind.ReplayLog, '{"type":"x"}'],
    ['bad.jsonl', Kind.ReplayLog, `\uFEFF${ndjson('g', 1)}`],
    ['bad.json', Kind.SimulationSnapshot, '{"seed":1,"events":[]}'],
    [
      'bad.mekbundle',
      Kind.VaultBundle,
      bundle('1.0.0', { signature: undefined }),
    ],
    ['bad.mekbundle', Kind.ReplayLog, ndjson('g', 1)],
    [
      'replay-index.json',
      Kind.ReplayIndex,
      JSON.stringify([
        { id: 'a', replaySource: 'future', path: 'swarm/a.jsonl' },
      ]),
    ],
    [
      'replay-index.json',
      Kind.ReplayIndex,
      JSON.stringify([
        { id: 'a', replaySource: 'swarm', path: 'swarm/b.jsonl' },
      ]),
    ],
    [
      'replay-index.json',
      Kind.ReplayIndex,
      JSON.stringify([{ id: 'a', replaySource: 'swarm', path: '../a.jsonl' }]),
    ],
  ])('rejects unrecognized shape %s (%s)', async (name, kind, contents) => {
    const root = await makeRoot('src', { [name]: contents });
    const result = await inventoryFiles(root, [{ path: name, kind }]);
    expect(codes(result)).toEqual([[Code.UnrecognizedShape, name]]);
  });

  it('rejects index links outside the inventory or to a non-log', async () => {
    const root = await makeRoot('src');
    const withoutLog = REQUESTS.filter(
      (request) => request.path !== 'simulation-reports/quick/quick-9.jsonl',
    );
    expect(codes(await inventoryFiles(root, withoutLog))).toEqual([
      [Code.ManifestLink, 'simulation-reports/replay-index.json'],
    ]);

    await writeTree(root, {
      'simulation-reports/replay-index.json': JSON.stringify([
        { id: 'x', replaySource: 'swarm', path: 'swarm/sim-1.jsonl' },
      ]),
    });
    expect(codes(await inventoryFiles(root, REQUESTS))).toEqual([
      [Code.UnrecognizedShape, 'simulation-reports/replay-index.json'],
    ]);
  });

  it('rejects an index that links one log twice', async () => {
    const root = await makeRoot('src', {
      'r/replay-index.json': JSON.stringify([
        { id: 's', replaySource: 'swarm', path: 'swarm/s.jsonl' },
        { id: 's', replaySource: 'quick', path: 'swarm/s.jsonl' },
      ]),
      'r/swarm/s.jsonl': ndjson('s', 1),
    });
    const result = await inventoryFiles(root, [
      { path: 'r/replay-index.json', kind: Kind.ReplayIndex },
      { path: 'r/swarm/s.jsonl', kind: Kind.ReplayLog },
    ]);
    expect(codes(result)).toEqual([[Code.ManifestLink, 'r/replay-index.json']]);
  });

  it('rejects a directory link on the path and a hard-linked file', async () => {
    const root = await makeRoot('src');
    const elsewhere = await makeRoot('elsewhere', {
      'x.jsonl': ndjson('x', 1),
    });
    await fs.symlink(elsewhere, path.join(root, 'linked'), 'junction');
    await fs.link(
      path.join(elsewhere, 'x.jsonl'),
      path.join(root, 'hard.jsonl'),
    );

    const linked = await inventoryFiles(root, [
      { path: 'linked/x.jsonl', kind: Kind.ReplayLog },
    ]);
    expect(codes(linked)).toEqual([[Code.Link, 'linked/x.jsonl']]);
    const hard = await inventoryFiles(root, [
      { path: 'hard.jsonl', kind: Kind.ReplayLog },
    ]);
    expect(codes(hard)).toEqual([[Code.Link, 'hard.jsonl']]);
  });
});

describe('reconcileInventories', () => {
  it('reports missing, unexpected and changed paths', async () => {
    const root = await makeRoot('src');
    const before = await inventoryFiles(root, REQUESTS);
    await writeTree(root, {
      'exports/lance.mekbundle': bundle('1.0.1'),
      'exports/extra.mekbundle': bundle('1.0.0'),
    });
    const after = await inventoryFiles(root, [
      ...REQUESTS.filter((r) => r.path !== 'exports/older.mekbundle'),
      { path: 'exports/extra.mekbundle', kind: Kind.VaultBundle },
    ]);
    if (!before.ok || !after.ok) throw new Error('inventory failed');
    const result = reconcileInventories(before.inventory, after.inventory);
    expect(result).toMatchObject({
      missing: ['exports/older.mekbundle'],
      unexpected: ['exports/extra.mekbundle'],
      changed: ['exports/lance.mekbundle'],
      clean: false,
    });
    expect(result.matched).toHaveLength(REQUESTS.length - 2);
    expect(reconcileInventories(before.inventory, before.inventory).clean).toBe(
      true,
    );
  });
});

describe('backupFiles and restoreFiles', () => {
  async function sourceState(root: string) {
    return Promise.all(
      Object.keys(TREE).map(async (relative) => {
        const target = path.join(root, ...relative.split('/'));
        const stat = await fs.stat(target);
        return [relative, sha(await fs.readFile(target)), stat.mtimeMs];
      }),
    );
  }

  it('backs up and restores exact bytes at the same paths, repeatably', async () => {
    const source = await makeRoot('src');
    const backupRoot = await makeRoot('backup', {});
    const target = await makeRoot('target', {});
    const sourceBefore = await sourceState(source);

    const backup = await backupFiles({
      sourceRoot: source,
      backupRoot,
      files: REQUESTS,
    });
    if (!backup.ok) throw new Error(JSON.stringify(backup.failures));
    expect(backup.copied).toHaveLength(REQUESTS.length);
    expect(await exists(path.join(backupRoot, BACKUP_RECEIPT_NAME))).toBe(true);
    for (const relative of Object.keys(TREE)) {
      expect(
        (
          await readAt(path.join(backupRoot, BACKUP_FILES_DIR), relative)
        ).equals(Buffer.from(TREE[relative])),
      ).toBe(true);
    }

    const again = await backupFiles({
      sourceRoot: source,
      backupRoot,
      files: REQUESTS,
    });
    expect(again).toMatchObject({ ok: true, copied: [] });
    if (again.ok) expect(again.alreadyPresent).toHaveLength(REQUESTS.length);

    const restore = await restoreFiles({ backupRoot, targetRoot: target });
    if (!restore.ok) throw new Error(JSON.stringify(restore.failures));
    expect(restore.copied).toHaveLength(REQUESTS.length);
    expect(restore.inventory).toEqual(backup.receipt.inventory);
    for (const relative of Object.keys(TREE)) {
      expect(
        (await readAt(target, relative)).equals(Buffer.from(TREE[relative])),
      ).toBe(true);
    }
    const repeat = await restoreFiles({ backupRoot, targetRoot: target });
    expect(repeat).toMatchObject({ ok: true, copied: [] });

    expect(await sourceState(source)).toEqual(sourceBefore);
  });

  it('refuses a conflicting backup destination before writing anything', async () => {
    const source = await makeRoot('src');
    const backupRoot = await makeRoot('backup', {
      [`${BACKUP_FILES_DIR}/exports/lance.mekbundle`]: bundle('1.0.1'),
    });
    const result = await backupFiles({
      sourceRoot: source,
      backupRoot,
      files: REQUESTS,
    });
    expect(codes(result)).toEqual([
      [Code.DestinationConflict, 'exports/lance.mekbundle'],
    ]);
    expect(await exists(path.join(backupRoot, BACKUP_RECEIPT_NAME))).toBe(
      false,
    );
    expect(
      await exists(path.join(backupRoot, BACKUP_FILES_DIR, 'snapshots')),
    ).toBe(false);
  });

  it.each([
    ['a backup', 'backup'],
    ['a restore', 'restore'],
  ])(
    'leaves no partly written file when %s is interrupted',
    async (_label, operation) => {
      const source = await makeRoot('src');
      const backupRoot = await makeRoot('backup', {});
      const target = await makeRoot('target', {});
      const input = { sourceRoot: source, backupRoot, files: REQUESTS };
      if (operation === 'restore') await backupFiles(input);
      const written =
        operation === 'restore'
          ? target
          : path.join(backupRoot, BACKUP_FILES_DIR);
      const destination = path.join(written, 'exports', 'lance.mekbundle');
      const writeFile = fs.writeFile;
      let visibleWhileWriting: boolean | undefined;
      // Writes half of the bundle's bytes, then fails like a full disk.
      const spy = jest
        .spyOn(fs, 'writeFile')
        .mockImplementation(async (file, data, options) => {
          if (
            !Buffer.from(data as Uint8Array).equals(
              Buffer.from(TREE['exports/lance.mekbundle']),
            )
          ) {
            return writeFile(file, data, options);
          }
          await writeFile(file, (data as Uint8Array).slice(0, 40), options);
          visibleWhileWriting = await exists(destination);
          throw Object.assign(new Error('disk full'), { code: 'ENOSPC' });
        });
      const run = () =>
        operation === 'restore'
          ? restoreFiles({ backupRoot, targetRoot: target })
          : backupFiles(input);

      await expect(run()).rejects.toThrow('disk full');
      spy.mockRestore();

      expect(visibleWhileWriting).toBe(false);
      expect(await fs.readdir(path.dirname(destination))).toEqual([]);
      expect((await run()).ok).toBe(true);
    },
  );

  it('refuses overlapping roots', async () => {
    const source = await makeRoot('src');
    const nested = path.join(source, 'backup');
    await fs.mkdir(nested);
    const result = await backupFiles({
      sourceRoot: source,
      backupRoot: nested,
      files: REQUESTS,
    });
    expect(codes(result)).toEqual([[Code.RootOverlap, '<source>,<backup>']]);
  });

  it('refuses to restore without a receipt or from a tampered backup', async () => {
    const source = await makeRoot('src');
    const backupRoot = await makeRoot('backup', {});
    const target = await makeRoot('target', {});
    const empty = await makeRoot('empty', {});
    expect(
      codes(await restoreFiles({ backupRoot: empty, targetRoot: target })),
    ).toEqual([[Code.InvalidReceipt, BACKUP_RECEIPT_NAME]]);

    const backup = await backupFiles({
      sourceRoot: source,
      backupRoot,
      files: REQUESTS,
    });
    expect(backup.ok).toBe(true);
    const tampered = path.join(
      backupRoot,
      BACKUP_FILES_DIR,
      'exports',
      'lance.mekbundle',
    );
    await fs.writeFile(tampered, bundle('1.0.2'));
    expect(
      codes(await restoreFiles({ backupRoot, targetRoot: target })),
    ).toEqual([[Code.BackupMismatch, 'exports/lance.mekbundle']]);
    expect(await exists(path.join(target, 'exports'))).toBe(false);
  });

  it('refuses a conflicting restore target and writes nothing', async () => {
    const source = await makeRoot('src');
    const backupRoot = await makeRoot('backup', {});
    const target = await makeRoot('target', {
      'exports/older.mekbundle': bundle('0.9.1'),
    });
    expect(
      (await backupFiles({ sourceRoot: source, backupRoot, files: REQUESTS }))
        .ok,
    ).toBe(true);
    const result = await restoreFiles({ backupRoot, targetRoot: target });
    expect(codes(result)).toEqual([
      [Code.DestinationConflict, 'exports/older.mekbundle'],
    ]);
    expect(await exists(path.join(target, 'simulation-reports'))).toBe(false);
    expect((await readAt(target, 'exports/older.mekbundle')).toString()).toBe(
      bundle('0.9.1'),
    );
  });
});
