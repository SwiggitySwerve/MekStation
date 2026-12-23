/**
 * Pinned source coverage must not depend on a converter's directory allowlist.
 * Port of test_source_inventory.py and ArchiveReconciliationTest.
 */
import { createHash } from 'node:crypto';
import { rmSync } from 'node:fs';
import path from 'node:path';

import { buildInventory, InventoryError } from '../source-inventory';
import { reconcileInventory } from '../source-reconciliation';
import { fixtureRepo, runCli } from './helpers';

const REPOSITORY = 'https://example.invalid/fixtures/unit-sources';
const FILES: Record<string, string> = {
  'data/mekfiles/meks/A.MTF': 'Config:QuadVee\n',
  'data/mekfiles/vehicles/Space name.blk':
    '<UnitType>FixedWingSupport</UnitType>\n',
  'data/mekfiles/other/Space name.blk':
    '<UnitType>FixedWingSupport</UnitType>\n',
  'data/mekfiles/support/Card.bfs': 'assetType: Emplacement\n',
  'data/mekfiles/metadata.txt': 'not a unit\n',
  'data/mekfiles/archive.zip': 'inventory only; expansion is separate\n',
  'outside.mtf': 'not in source tree\n',
};

/** A ZIP with one stored member `A.mtf` that holds `Config:Biped\n`. */
const ZIP = Buffer.from(
  'UEsDBBQAAAAAAAAAIQBntYa/DQAAAA0AAAAFAAAAQS5tdGZDb25maWc6QmlwZWQKUEsBAhQDFAAAAAAAAAAhAGe1hr8NAAAADQAAAAUAAAAAAAAAAAAAAIABAAAAAEEubXRmUEsFBgAAAAABAAEAMwAAADAAAAAAAA==',
  'base64',
);

let fixture: ReturnType<typeof fixtureRepo>;
beforeEach(() => {
  fixture = fixtureRepo(FILES);
});
afterEach(() => fixture.dispose());

const inventory = (commit = fixture.head) =>
  buildInventory(fixture.repo, commit, { repository: REPOSITORY });
const args = (commit = fixture.head) => [
  '--repo',
  fixture.repo,
  '--repository',
  REPOSITORY,
  '--commit',
  commit,
];
const loadRows = () =>
  inventory()
    .entries.filter((entry) => entry.kind === 'source')
    .map((entry) => ({
      path: entry.path,
      sha256: entry.sha256,
      status: 'loaded',
      entityClass: 'Fixture',
      chassis: entry.path,
      model: '',
    }));

describe('source inventory', () => {
  it('keeps the supplied repository identity', () => {
    const fork = buildInventory(fixture.repo, fixture.head, {
      repository: 'https://example.invalid/fork/units',
    });
    expect(inventory().repository).toBe(REPOSITORY);
    expect(fork.repository).toBe('https://example.invalid/fork/units');
    expect(fork.entries).toEqual(inventory().entries);
  });

  it.each(['', ' ', '\n', ' https://example.invalid/units'])(
    'rejects the identity %j',
    (repository) => {
      expect(() =>
        buildInventory(fixture.repo, fixture.head, { repository }),
      ).toThrow(InventoryError);
    },
  );

  it('records every format, path and hash without deduplication', () => {
    const report = inventory();
    expect(report.commit).toBe(fixture.head);
    expect(report.schemaVersion).toBe(1);
    expect(Object.fromEntries(report.summary.byFormat)).toEqual({
      blk: 2,
      bfs: 1,
      mtf: 1,
    });
    expect(report.summary).toMatchObject({
      sourceFiles: 4,
      otherFiles: 1,
      archiveFiles: 1,
    });
    expect([report.entityLoading, report.parity]).toEqual([
      'not-run',
      'not-run',
    ]);
    const paths = report.entries.map((entry) => entry.path);
    expect(paths).toEqual([...paths].sort());
    expect(paths).toHaveLength(6);
    for (const entry of report.entries) {
      const content = FILES[entry.path] ?? '';
      expect(entry.sha256).toBe(
        createHash('sha256').update(content).digest('hex'),
      );
      expect(entry.bytes).toBe(Buffer.byteLength(content));
      expect(entry.blob).toBe(
        fixture.git(['rev-parse', `${fixture.head}:${entry.path}`]),
      );
    }
  });

  it('ignores dirty, deleted and untracked files', () => {
    const before = inventory();
    fixture.write('data/mekfiles/meks/A.MTF', 'changed');
    rmSync(path.join(fixture.repo, 'data/mekfiles/support/Card.bfs'));
    fixture.write('data/mekfiles/untracked.blk', 'untracked');
    expect(inventory()).toEqual(before);
  });

  it.each(['HEAD', 'short', '0'.repeat(40), '--all'])(
    'requires a full existing commit, not %s',
    (revision) => {
      const commit = revision === 'short' ? fixture.head.slice(0, 8) : revision;
      expect(() => inventory(commit)).toThrow(InventoryError);
    },
  );

  it('is not changed by git replace', () => {
    const before = inventory();
    const original = fixture.git([
      'rev-parse',
      `${fixture.head}:data/mekfiles/meks/A.MTF`,
    ]);
    const replacement = fixture.git(
      ['hash-object', '-w', '--stdin'],
      'Config:Biped\n',
    );
    fixture.git(['replace', original, replacement]);
    expect(inventory()).toEqual(before);
  });

  it('fails on an empty source denominator', () => {
    fixture.git(['rm', '-qr', 'data/mekfiles']);
    const commit = fixture.commit();
    expect(() => inventory(commit)).toThrow('no source definitions');
  });

  it('cannot claim coverage of a non-regular entry', () => {
    const blob = fixture.git(
      ['hash-object', '-w', '--stdin'],
      '../outside.mtf',
    );
    fixture.git([
      'update-index',
      '--add',
      '--cacheinfo',
      `120000,${blob},data/mekfiles/link.mtf`,
    ]);
    const commit = fixture.commit();
    expect(() => inventory(commit)).toThrow('non-regular');
  });

  it('writes a deterministic report and nothing on failure', () => {
    const first = runCli('source-inventory.ts', args());
    expect(first.status).toBe(0);
    expect(runCli('source-inventory.ts', args()).stdout).toEqual(first.stdout);
    expect(JSON.parse(first.stdout.toString()).entries).toEqual(
      inventory().entries,
    );
    const failure = runCli('source-inventory.ts', args('HEAD'));
    expect(failure.status).not.toBe(0);
    expect(failure.stdout.toString()).toBe('');
    expect(failure.stderr.toString()).toContain('full commit');
    const missing = runCli('source-inventory.ts', [
      '--repo',
      fixture.repo,
      '--commit',
      fixture.head,
    ]);
    expect(missing.status).not.toBe(0);
    expect(missing.stdout.toString()).toBe('');
    expect(missing.stderr.toString()).toContain('--repository');
  });

  it('reconciles loads deterministically and prints nothing on failure', () => {
    const loads = path.join(fixture.repo, 'loads.jsonl');
    fixture.write(
      'loads.jsonl',
      loadRows()
        .map((row) => JSON.stringify(row))
        .join('\n'),
    );
    const run = () =>
      runCli('source-inventory.ts', [...args(), '--loads', loads]);
    // The archive of the fixture is unreadable on purpose.
    const broken = run();
    expect(broken.status).not.toBe(0);
    expect(broken.stdout.toString()).toBe('');
    expect(broken.stderr.toString()).toContain('Cannot expand archive');
    fixture.git(['rm', '-q', 'data/mekfiles/archive.zip']);
    fixture.head = fixture.commit();
    const first = run();
    expect(first.status).toBe(0);
    expect(run().stdout).toEqual(first.stdout);
    expect(JSON.parse(first.stdout.toString()).entityLoading).toBe(
      'reconciled-java-loads',
    );
    fixture.write('loads.jsonl', '');
    const failure = run();
    expect(failure.status).not.toBe(0);
    expect(failure.stdout.toString()).toBe('');
  });

  it('hashes and joins archive members', () => {
    fixture.write('data/mekfiles/archive.zip', ZIP);
    fixture.git([
      'rm',
      '-q',
      ...Object.keys(FILES).filter((name) => /\.(MTF|mtf|blk|bfs)$/.test(name)),
    ]);
    fixture.git(['add', 'data/mekfiles/archive.zip']);
    const commit = fixture.commit();
    const report = buildInventory(fixture.repo, commit, {
      repository: REPOSITORY,
      archiveMembers: true,
    });
    const member = report.entries.find((entry) => entry.path.includes('!/'));
    expect(member?.sha256).toBe(
      createHash('sha256').update('Config:Biped\n').digest('hex'),
    );
    expect(report.summary.archiveMembers).toBe(1);
    const rows = report.entries
      .filter((entry) => entry.kind === 'source')
      .map((entry) => ({
        path: entry.path,
        sha256: entry.sha256,
        status: 'loaded',
        entityClass: 'Fixture',
        chassis: entry.path,
        model: '',
      }));
    expect(reconcileInventory(report, rows).totals.archiveMembers).toBe(1);
  });
});
