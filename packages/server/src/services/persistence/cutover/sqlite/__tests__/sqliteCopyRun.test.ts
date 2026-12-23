/**
 * Offline copy run over a real campaign database and a separate real match
 * database. The run must include rows that exist only in each `-wal`, leave
 * the originals byte-identical, retain their raw files, record per-table
 * hashes, keys and edges, repeat to the same run, survive interruption at
 * every stage and refuse a source that changes during the copy.
 *
 * @spec packages/server/src/services/persistence/cutover/RULES.md (Phase 5)
 * @spec openspec/specs/campaign-persistence/spec.md
 */
import Database from 'better-sqlite3';
import { createHash } from 'node:crypto';
import fs, {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import {
  SqliteCopyErrorCode,
  SqliteCopyStage,
  createSqliteCopyRun,
  inventorySqliteDatabase,
  verifySqliteCopyRun,
  type ICreateSqliteCopyRunOptions,
} from '@/services/persistence/cutover/sqlite';

import {
  BLOB_BYTES,
  LATEST_DESIGN_ID,
  buildRepresentativeStores,
  type IRepresentativeStores,
} from './representativeStores';

const QUIET = { writersStopped: true, note: 'test fixture' } as const;

function sha(file: string): string {
  return createHash('sha256').update(readFileSync(file)).digest('hex');
}

function rawFiles(main: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const suffix of ['', '-wal', '-journal']) {
    if (existsSync(main + suffix)) out[suffix || 'main'] = sha(main + suffix);
  }
  return out;
}

describe('createSqliteCopyRun', () => {
  let dir: string;
  let stores: IRepresentativeStores;
  let destinationDir: string;
  let options: ICreateSqliteCopyRunOptions;

  beforeEach(async () => {
    dir = mkdtempSync(path.join(tmpdir(), 'mek-dbcopy-'));
    stores = await buildRepresentativeStores(dir);
    destinationDir = path.join(dir, 'copies');
    options = {
      sources: [
        { label: 'campaign', path: stores.campaignPath },
        { label: 'match', path: stores.matchPath },
      ],
      destinationDir,
      quiescence: QUIET,
    };
  });

  afterEach(() => {
    stores.close();
    rmSync(dir, { recursive: true, force: true });
  });

  it('copies rows that live only in the WAL and leaves the originals untouched', async () => {
    // Precondition: the newest design is not in the main file yet.
    const mainOnly = path.join(dir, 'main-only', 'probe.db');
    mkdirSync(path.dirname(mainOnly));
    copyFileSync(stores.campaignPath, mainOnly);
    const probe = new Database(mainOnly);
    let inMain = 0;
    try {
      const hasTable = probe
        .prepare("SELECT 1 FROM sqlite_schema WHERE name = 'custom_units'")
        .get();
      inMain = hasTable
        ? (
            probe
              .prepare('SELECT COUNT(*) AS n FROM custom_units WHERE id = ?')
              .get(LATEST_DESIGN_ID) as { n: number }
          ).n
        : 0;
    } finally {
      probe.close();
    }
    expect(inMain).toBe(0);
    expect(existsSync(`${stores.campaignPath}-wal`)).toBe(true);

    const before = {
      campaign: rawFiles(stores.campaignPath),
      match: rawFiles(stores.matchPath),
    };
    const liveCampaign = inventorySqliteDatabase(stores.campaignDb()).inventory;
    const liveMatch = inventorySqliteDatabase(stores.matchDb()).inventory;

    const result = await createSqliteCopyRun(options);

    expect(result.reused).toBe(false);
    expect(path.dirname(result.runDir)).toBe(destinationDir);
    expect(rawFiles(stores.campaignPath)).toEqual(before.campaign);
    expect(rawFiles(stores.matchPath)).toEqual(before.match);

    const [campaign, match] = result.manifest.databases;
    expect(campaign.label).toBe('campaign');
    expect(campaign.inventory.contentHash).toBe(liveCampaign.contentHash);
    expect(match.inventory.contentHash).toBe(liveMatch.contentHash);
    expect(campaign.inventory.integrity).toEqual(['ok']);

    const snapshot = new Database(
      path.join(result.runDir, campaign.snapshot.file),
      { readonly: true },
    );
    try {
      expect(
        snapshot
          .prepare('SELECT COUNT(*) AS n FROM custom_units WHERE id = ?')
          .get(LATEST_DESIGN_ID),
      ).toEqual({ n: 1 });
      expect(
        (
          snapshot
            .prepare('SELECT payload FROM legacy_unknown_blobs')
            .get() as { payload: Buffer }
        ).payload.equals(BLOB_BYTES),
      ).toBe(true);
      expect(snapshot.pragma('journal_mode', { simple: true })).toBe('delete');
    } finally {
      snapshot.close();
    }

    const tables = new Map(campaign.inventory.tables.map((t) => [t.name, t]));
    expect(tables.get('custom_units')?.rowCount).toBe(2);
    expect(tables.get('unit_versions')?.rowCount).toBe(3);
    expect(tables.get('legacy_unknown_notes')?.rowCount).toBe(2);
    expect(campaign.inventory.edges).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          fromTable: 'unit_versions',
          toTable: 'custom_units',
          edgeCount: 3,
          danglingCount: 0,
        }),
      ]),
    );
    const events = match.inventory.tables.find(
      (t) => t.name === 'mp_match_events',
    );
    expect(events?.rowCount).toBe(3);

    const keys = JSON.parse(
      readFileSync(path.join(result.runDir, campaign.keysFile.file), 'utf8'),
    ) as Record<string, string[]>;
    expect(keys.custom_units).toEqual([
      '["s:design-latest"]',
      '["s:design-versioned"]',
    ]);

    // Retained originals are the source bytes, WAL included.
    for (const original of campaign.originals) {
      const retained = path.join(result.runDir, original.file);
      expect(sha(retained)).toBe(original.sha256);
    }
    expect(campaign.originals.map((o) => o.role)).toEqual(
      expect.arrayContaining(['main', 'wal']),
    );
    expect(campaign.originals.find((o) => o.role === 'main')?.sha256).toBe(
      before.campaign.main,
    );

    const verification = await verifySqliteCopyRun({
      runDir: result.runDir,
      expectedRunHash: result.runHash,
    });
    expect(verification.problems).toEqual([]);
    expect(verification.ok).toBe(true);
  });

  it('repeats to the same verified run without a second copy', async () => {
    const first = await createSqliteCopyRun(options);
    const second = await createSqliteCopyRun(options);
    expect(second.reused).toBe(true);
    expect(second.runDir).toBe(first.runDir);
    expect(second.runHash).toBe(first.runHash);
    expect(readdirSync(destinationDir)).toEqual([path.basename(first.runDir)]);
  });

  it.each([
    SqliteCopyStage.Fingerprinted,
    SqliteCopyStage.OriginalsRetained,
    SqliteCopyStage.SnapshotWritten,
    SqliteCopyStage.Inventoried,
    SqliteCopyStage.ManifestWritten,
  ])('leaves no completed run when interrupted after %s', async (stage) => {
    const before = rawFiles(stores.campaignPath);
    await expect(
      createSqliteCopyRun({
        ...options,
        hooks: {
          afterStage: (reached) => {
            if (reached === stage) throw new Error(`crash at ${stage}`);
          },
        },
      }),
    ).rejects.toThrow(`crash at ${stage}`);
    expect(
      readdirSync(destinationDir).filter((name) => name.startsWith('run-')),
    ).toEqual([]);
    expect(rawFiles(stores.campaignPath)).toEqual(before);

    const retry = await createSqliteCopyRun(options);
    expect(retry.reused).toBe(false);
    expect(retry.incompleteRuns.length).toBe(1);
    expect((await verifySqliteCopyRun({ runDir: retry.runDir })).ok).toBe(true);
  });

  it('refuses a source that changes while it is being copied', async () => {
    await expect(
      createSqliteCopyRun({
        ...options,
        hooks: {
          afterStage: (stage) => {
            if (stage === SqliteCopyStage.Fingerprinted) {
              stores.writeAnotherDesign('design-written-mid-copy');
            }
          },
        },
      }),
    ).rejects.toMatchObject({
      code: SqliteCopyErrorCode.SourceChangedDuringCopy,
    });
    expect(
      readdirSync(destinationDir).filter((name) => name.startsWith('run-')),
    ).toEqual([]);
  });

  it('requires explicit, distinct paths and stopped writers', async () => {
    const refuse = (patch: Partial<ICreateSqliteCopyRunOptions>) =>
      expect(
        createSqliteCopyRun({ ...options, ...patch }),
      ).rejects.toMatchObject({
        code: expect.stringMatching(/InvalidOptions|RefusedPath/),
      });
    await refuse({
      sources: [{ label: 'campaign', path: 'data/mekstation.db' }],
    });
    await refuse({ sources: [{ label: 'campaign', path: ':memory:' }] });
    await refuse({
      sources: [
        { label: 'campaign', path: stores.campaignPath },
        { label: 'campaign', path: stores.matchPath },
      ],
    });
    await refuse({
      sources: [
        { label: 'campaign', path: stores.campaignPath },
        { label: 'match', path: stores.campaignPath },
      ],
    });
    await refuse({
      sources: [{ label: 'Bad Label', path: stores.campaignPath }],
    });
    await refuse({ destinationDir: 'relative/copies' });
    await refuse({ destinationDir: path.dirname(stores.campaignPath) });
    await refuse({
      quiescence: { writersStopped: false } as unknown as typeof QUIET,
    });
    await refuse({
      sources: [
        { label: 'campaign', path: path.resolve('data', 'mekstation.db') },
      ],
    });
    const previous = process.env.MULTIPLAYER_DB_PATH;
    process.env.MULTIPLAYER_DB_PATH = stores.matchPath;
    try {
      await expect(createSqliteCopyRun(options)).rejects.toMatchObject({
        code: SqliteCopyErrorCode.RefusedPath,
      });
    } finally {
      if (previous === undefined) delete process.env.MULTIPLAYER_DB_PATH;
      else process.env.MULTIPLAYER_DB_PATH = previous;
    }
    await expect(
      createSqliteCopyRun({
        ...options,
        sources: [
          { label: 'campaign', path: path.join(dir, 'missing', 'x.db') },
        ],
      }),
    ).rejects.toMatchObject({ code: SqliteCopyErrorCode.SourceMissing });
    expect(existsSync(destinationDir)).toBe(false);
  });

  it('does not hash disposable work copies while still hashing sources, retained originals, final snapshots and keys', async () => {
    const readStreamSpy = jest.spyOn(fs, 'createReadStream');
    try {
      const result = await createSqliteCopyRun(options);
      const hashedPaths = readStreamSpy.mock.calls.map(([p]) =>
        String(p).replace(/\\/g, '/'),
      );
      expect(hashedPaths.some((p) => p.includes('/work/'))).toBe(false);
      expect(hashedPaths.some((p) => p.endsWith('/snapshot/campaign.db'))).toBe(
        true,
      );
      expect(
        hashedPaths.some((p) => p.endsWith('/inventory/campaign.keys.json')),
      ).toBe(true);
      expect(hashedPaths.some((p) => p.includes('/originals/campaign/'))).toBe(
        true,
      );
      const verification = await verifySqliteCopyRun({
        runDir: result.runDir,
        expectedRunHash: result.runHash,
      });
      expect(verification.ok).toBe(true);
    } finally {
      readStreamSpy.mockRestore();
    }
  });
});
