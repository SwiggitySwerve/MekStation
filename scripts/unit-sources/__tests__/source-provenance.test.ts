/**
 * The producer boundary over a real immutable inventory, including that a
 * failed command prints nothing. Port of test_source_provenance.py.
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { rmSync } from 'node:fs';
import path from 'node:path';

import { buildInventory, InventoryError } from '../source-inventory';
import { buildSourceProvenance } from '../source-provenance';
import { fixtureRepo, ROOT, runCli } from './helpers';

const REPOSITORY = 'https://example.invalid/fixtures/units';
const FILES: Record<string, string> = {
  'data/mekfiles/A/Same.MTF': 'Config:Biped\r\n',
  'data/mekfiles/B/Same.MTF': 'Config:Biped\r\n',
  'data/mekfiles/C/Source.blk': '<UnitType>Tank</UnitType>\n',
  'data/mekfiles/D/Card.bfs': 'assetType: Emplacement\n',
  'data/mekfiles/info.txt': 'metadata\n',
};
const hash = (content: string) =>
  createHash('sha256').update(content).digest('hex');

let fixture: ReturnType<typeof fixtureRepo>;
beforeEach(() => {
  fixture = fixtureRepo(FILES);
});
afterEach(() => fixture.dispose());

const produce = (repository = REPOSITORY, commit = fixture.head) =>
  buildSourceProvenance(fixture.repo, commit, { repository });
const args = () => [
  '--repo',
  fixture.repo,
  '--commit',
  fixture.head,
  '--repository',
  REPOSITORY,
];
const run = (extra = args()) => runCli('source-provenance.ts', extra);

describe('source provenance', () => {
  it('keeps all rows, order, multiplicity and original bytes', () => {
    const inventory = buildInventory(fixture.repo, fixture.head, {
      repository: REPOSITORY,
    });
    const document = produce();
    expect(document.format).toBe('battletech-source-provenance');
    expect(document.version).toBe('1.0.0');
    const rows = inventory.entries.filter((row) => row.kind === 'source');
    expect(document.sources).toHaveLength(inventory.summary.sourceFiles);
    expect(document.sources).toEqual(
      rows.map((row) => ({
        source: {
          kind: 'git',
          repository: REPOSITORY,
          commit: fixture.head,
          path: row.path,
          blob: row.blob,
        },
        originalFormat: row.format,
        sha256: hash(FILES[row.path] ?? ''),
      })),
    );
    expect(document.sources[0]?.sha256).toBe(document.sources[1]?.sha256);
    expect(document.sources[0]?.sha256).not.toBe(hash('Config:Biped\n'));
  });

  it('ignores the dirty tree and writes deterministic output', () => {
    const before = produce();
    fixture.write('data/mekfiles/A/Same.MTF', 'changed');
    rmSync(path.join(fixture.repo, 'data/mekfiles/B/Same.MTF'));
    fixture.write('data/mekfiles/untracked.mtf', 'untracked');
    const first = run();
    expect(first.status).toBe(0);
    expect(run().stdout).toEqual(first.stdout);
    expect(JSON.parse(first.stdout.toString())).toEqual(before);
    expect(first.stderr.toString()).toBe('');
  });

  it('writes output that the independent Zod consumer accepts', () => {
    fixture.write('provenance.json', run().stdout);
    fixture.write(
      'inventory.json',
      runCli('source-inventory.ts', args()).stdout,
    );
    const result = spawnSync(
      process.execPath,
      [
        '--import',
        'tsx',
        path.join(
          ROOT,
          'scripts/__tests__/support/source-provenance-consumer.ts',
        ),
        path.join(fixture.repo, 'provenance.json'),
        path.join(fixture.repo, 'inventory.json'),
      ],
      { cwd: ROOT },
    );
    expect(result.stderr.toString()).toBe('');
    expect(JSON.parse(result.stdout.toString()).acceptedRows).toBe(4);
  });

  it.each([
    '',
    ' https://example.invalid/units',
    'ssh://example.invalid/units',
    'https://example.invalid/units/',
    'https://user:secret@example.invalid/units',
    'https://example.invalid/units?query=1',
    'https://example.invalid/units\n',
  ])('rejects the identity %j', (identity) => {
    expect(() => produce(identity)).toThrow(InventoryError);
  });

  it('requires the identity on the command line', () => {
    const missing = run(args().slice(0, -2));
    expect(missing.status).not.toBe(0);
    expect(missing.stdout.toString()).toBe('');
  });

  it('fails on an archive with its path and no partial output', () => {
    fixture.write('data/mekfiles/Archive.ZIP', 'unsupported container');
    fixture.git(['add', '.']);
    fixture.head = fixture.commit();
    expect(() => produce()).toThrow(/archive.*Archive\.ZIP/);
    const result = run();
    expect(result.status).not.toBe(0);
    expect(result.stdout.toString()).toBe('');
    expect(result.stderr.toString()).toContain('Archive.ZIP');
  });

  it.each(['HEAD', 'short', '0'.repeat(40)])(
    'requires a full commit, not %s',
    (revision) => {
      const commit = revision === 'short' ? fixture.head.slice(0, 8) : revision;
      expect(() => produce(REPOSITORY, commit)).toThrow(InventoryError);
    },
  );

  it('rejects an unrepresentable path without normalizing it', () => {
    const blob = fixture.git([
      'rev-parse',
      `${fixture.head}:data/mekfiles/A/Same.MTF`,
    ]);
    let tree = fixture.git(
      ['mktree', '-z'],
      `100644 blob ${blob}\tbad\tname.mtf\0`,
    );
    for (const name of ['mekfiles', 'data'])
      tree = fixture.git(['mktree', '-z'], `040000 tree ${tree}\t${name}\0`);
    const commit = fixture.git(
      [...fixture.identity, 'commit-tree', tree],
      'fixture\n',
    );
    expect(() => produce(REPOSITORY, commit)).toThrow('schema');
  });
});
