// `npm run miniatures:fetch` against a made-up pack folder and a fake network:
// writes, skips, resumes, and writes nothing from a bundle that fails a check.
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';

import { bundleTransfers } from '../fetch/resumeBundle';
import { runFetch, type IFetchSummary } from '../fetch/run';
import { folderSource, httpSource, type IHttpResponse } from '../fetch/source';
import {
  type IFetchRequest,
  type IPackPin,
  type IPackSource,
} from '../fetch/types';
import {
  makeFixture,
  makeV2Fixture,
  writePack,
  type IFixture,
  type IIndexShape,
  type IPackEdits,
} from './fetchFixture.test-support';

const EVERYTHING: IFetchRequest = { bodies: null, thumbnails: false };

const pinFor = (index: { sha256: string; bytes: number }): IPackPin => ({
  repository: 'example/pack',
  tag: 'pack-2',
  baseUrl: 'https://example.invalid/pack-2',
  index,
});
const UNPINNED = pinFor({ sha256: '', bytes: 0 });

function counting(source: IPackSource, reads: string[]): IPackSource {
  return {
    label: source.label,
    read: (name) => {
      reads.push(name);
      return source.read(name);
    },
  };
}

interface IRun {
  readonly summary: IFetchSummary;
  readonly reads: string[];
  readonly lines: string[];
}

async function run(
  fixture: IFixture,
  options: {
    request?: IFetchRequest;
    pin?: IPackPin;
    force?: boolean;
    dryRun?: boolean;
    prune?: boolean;
  } = {},
): Promise<IRun> {
  const reads: string[] = [];
  const lines: string[] = [];
  const summary = await runFetch({
    manifestRoot: fixture.manifestRoot,
    dest: fixture.dest,
    source: counting(folderSource(fixture.pack), reads),
    pin: options.pin ?? UNPINNED,
    request: options.request ?? EVERYTHING,
    dryRun: options.dryRun ?? false,
    force: options.force ?? false,
    prune: options.prune ?? false,
    log: (line) => lines.push(line),
  });
  return { summary, reads, lines };
}

/** Paths under the destination, relative and with forward slashes. */
function written(fixture: IFixture): string[] {
  if (!existsSync(fixture.dest)) return [];
  return readdirSync(fixture.dest, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile())
    .map((e) =>
      join(e.parentPath, e.name)
        .slice(fixture.dest.length + 1)
        .split('\\')
        .join('/'),
    )
    .sort();
}

function freshPack(edits?: IPackEdits): IFixture {
  const fixture = makeFixture();
  writePack(fixture, edits);
  return fixture;
}

const allPaths = (fixture: IFixture) => fixture.files.map((f) => f.path).sort();

/** Bytes of every published (compressed) bundle, as the index records them. */
function publishedBytes(fixture: IFixture): number {
  const index = JSON.parse(
    readFileSync(join(fixture.pack, 'index.json'), 'utf8'),
  ) as IIndexShape;
  return [
    index.thumbnails,
    ...index.gallery,
    ...index.mounts,
    index.weapons,
  ].reduce((n, b) => n + b.bytes, 0);
}

function expectInstalledBytes(fixture: ReturnType<typeof freshPack>) {
  for (const file of fixture.files)
    expect(readFileSync(join(fixture.dest, file.path)).equals(file.data)).toBe(
      true,
    );
}

function expectNothingFetched(
  second: Awaited<ReturnType<typeof run>>,
  fixture: ReturnType<typeof freshPack>,
) {
  expect(second.summary.ok).toBe(true);
  expect(second.summary.bundlesFetched).toBe(0);
  expect(second.summary.filesWritten).toBe(0);
  expect(second.summary.filesPresent).toBe(fixture.files.length);
  expect(second.summary.bytes).toBe(0);
  expect(second.reads).toEqual(['index.json']);
}

it('fetches every file byte for byte and reports one summary line', async () => {
  const fixture = freshPack();
  const { summary, lines } = await run(fixture);
  expect(summary.failures).toEqual([]);
  expect(summary.ok).toBe(true);
  expect(summary.bundlesFetched).toBe(6);
  expect(summary.filesWritten).toBe(fixture.files.length);
  expect(summary.filesPresent).toBe(0);
  expect(written(fixture)).toEqual(allPaths(fixture));
  expectInstalledBytes(fixture);
  expect(lines[lines.length - 1]).toMatch(
    /6 bundles fetched, 22 files written, 0 files already present, \d+ bytes/,
  );
});

it('downloads nothing on a second run', async () => {
  const fixture = freshPack();
  await run(fixture);
  expectNothingFetched(await run(fixture), fixture);

  const forced = await run(fixture, { force: true });
  expect(forced.summary.bundlesFetched).toBe(6);
  expect(forced.summary.filesWritten).toBe(fixture.files.length);
});

it('resumes: refetches only the bundles with a missing or wrong file', async () => {
  const fixture = freshPack();
  await run(fixture);
  rmSync(join(fixture.dest, 'miniatures/bravo-b2.studio.glb'));
  const broken = join(fixture.dest, 'miniature-mounts/trial-alpha-x.webp');
  writeFileSync(broken, Buffer.from('not a thumbnail'));
  const { summary, reads } = await run(fixture);
  expect(summary.ok).toBe(true);
  expect(reads.sort()).toEqual([
    'gallery.bravo-b2.bin.br',
    'index.json',
    'thumbnails.bin.br',
  ]);
  expect(summary.bundlesFetched).toBe(2);
  expect(summary.filesWritten).toBe(2);
  expect(summary.filesPresent).toBe(fixture.files.length - 2);
  expectInstalledBytes(fixture);
});

it('writes nothing from a bundle with one flipped byte and names it', async () => {
  const fixture = freshPack({
    tamper: (name, data) => {
      if (name !== 'gallery.alpha-a1.bin.br') return data;
      const out = Buffer.from(data);
      out[out.length >> 1] ^= 0x10;
      return out;
    },
  });
  const { summary } = await run(fixture);
  expect(summary.ok).toBe(false);
  expect(summary.failures.join('\n')).toMatch(/gallery\.alpha-a1\.bin\.br/);
  const files = written(fixture);
  expect(
    files.filter(
      (p) => p.startsWith('miniatures/alpha-a1') && p.endsWith('.glb'),
    ),
  ).toEqual([]);
  expect(files).toContain('miniatures/bravo-b2.board.glb');
});

it('writes nothing from a short bundle and names it', async () => {
  const fixture = freshPack({
    tamper: (name, data) =>
      name === 'mounts.alpha-a1-pose.bin.br' ? data.subarray(0, -3) : data,
  });
  const { summary } = await run(fixture);
  expect(summary.ok).toBe(false);
  expect(summary.failures.join('\n')).toMatch(/mounts\.alpha-a1-pose\.bin\.br/);
  expect(
    written(fixture).filter(
      (p) => p.startsWith('miniature-mounts/trial-alpha') && p.endsWith('.glb'),
    ),
  ).toEqual([]);
});

it('writes nothing from a bundle whose member differs from the manifest', async () => {
  const fixture = freshPack({
    rewrite: (name, data) => {
      if (name !== 'gallery.bravo-b2.bin.br') return data;
      const out = Buffer.from(data);
      out[0] ^= 1;
      return out;
    },
  });
  const { summary } = await run(fixture);
  expect(summary.ok).toBe(false);
  expect(summary.failures.join('\n')).toMatch(
    /miniatures\/bravo-b2\.board\.glb/,
  );
  expect(
    written(fixture).filter(
      (p) => p.startsWith('miniatures/bravo-b2') && p.endsWith('.glb'),
    ),
  ).toEqual([]);
});

it('writes nothing from a bundle that is not the encoding its index names', async () => {
  const fixture = freshPack({
    encoded: (name, data) =>
      name === 'gallery.bravo-b2.bin.br' ? Buffer.from('not brotli') : data,
  });
  const { summary } = await run(fixture);
  expect(summary.ok).toBe(false);
  expect(summary.failures.join('\n')).toMatch(/gallery\.bravo-b2\.bin\.br/);
  expect(
    written(fixture).filter(
      (p) => p.startsWith('miniatures/bravo-b2') && p.endsWith('.glb'),
    ),
  ).toEqual([]);
  expect(written(fixture)).toContain('miniatures/alpha-a1.board.glb');
});

it.each<[string, IPackEdits, RegExp]>([
  [
    'an index member that is not in the manifest',
    {
      index: (index) => {
        index.gallery[0].files.push({
          path: 'miniatures/extra.webp',
          bytes: 1,
          sha256: 'e'.repeat(64),
        });
        return index;
      },
    },
    /miniatures\/extra\.webp/,
  ],
  [
    'a manifest file that no bundle supplies',
    {
      index: (index) => {
        index.gallery = index.gallery.filter(
          (b) => b.referenceId !== 'bravo-b2',
        );
        return index;
      },
    },
    /bravo-b2\.board\.glb.*gallery\.bravo-b2\.bin\.br/,
  ],
  [
    'a member path that tries to leave the pack folders',
    {
      index: (index) => {
        index.gallery[0].files[0].path = 'miniatures/../../../outside.glb';
        return index;
      },
    },
    /outside\.glb/,
  ],
])('writes nothing at all for %s', async (_label, edits, message) => {
  const fixture = freshPack(edits);
  const { summary, reads } = await run(fixture);
  expect(summary.ok).toBe(false);
  expect(summary.failures.join('\n')).toMatch(message);
  expect(reads).toEqual(['index.json']);
  expect(written(fixture)).toEqual([]);
  expect(existsSync(join(fixture.root, 'outside.glb'))).toBe(false);
});

it('rejects an index whose hash differs from the pin and writes nothing', async () => {
  const fixture = makeFixture();
  const digest = writePack(fixture);
  const wrong = await run(fixture, {
    pin: pinFor({ ...digest, sha256: 'f'.repeat(64) }),
  });
  expect(wrong.summary.ok).toBe(false);
  expect(wrong.summary.failures.join('\n')).toMatch(/index\.json/);
  expect(wrong.reads).toEqual(['index.json']);
  expect(written(fixture)).toEqual([]);
  const right = await run(fixture, { pin: pinFor(digest) });
  expect(right.summary.ok).toBe(true);
});

it('fetches only the named body, its mounts and weapons and, when asked, the thumbnails', async () => {
  const fixture = freshPack();
  const { summary, reads } = await run(fixture, {
    request: { bodies: ['alpha-a1'], thumbnails: false },
  });
  expect(summary.ok).toBe(true);
  expect(reads.sort()).toEqual([
    'gallery.alpha-a1.bin.br',
    'index.json',
    'mounts.alpha-a1-pose.bin.br',
    'weapons.bin.br',
  ]);
  expect(written(fixture)).toEqual([
    'miniature-mounts/trial-alpha-x.board.glb',
    'miniature-mounts/trial-alpha-x.studio.glb',
    'miniature-mounts/trial-alpha-y.board.glb',
    'miniature-mounts/trial-alpha-y.studio.glb',
    'miniature-weapons/boom-short.board.glb',
    'miniature-weapons/boom-short.studio.glb',
    'miniature-weapons/zap-long.board.glb',
    'miniature-weapons/zap-long.studio.glb',
    'miniatures/alpha-a1-pose.board.glb',
    'miniatures/alpha-a1-pose.studio.glb',
    'miniatures/alpha-a1.board.glb',
    'miniatures/alpha-a1.studio.glb',
  ]);
  const thumbs = await run(fixture, {
    request: { bodies: null, thumbnails: true },
  });
  expect(thumbs.reads.sort()).toEqual(['index.json', 'thumbnails.bin.br']);
  expect(thumbs.summary.filesWritten).toBe(6);
});

it('a dry run reports bundles and bytes and writes nothing', async () => {
  const fixture = freshPack();
  const { summary, reads, lines } = await run(fixture, { dryRun: true });
  expect(summary.ok).toBe(true);
  expect(reads).toEqual(['index.json']);
  expect(written(fixture)).toEqual([]);
  const total = publishedBytes(fixture);
  expect(total).toBeLessThan(
    fixture.files.reduce((n, f) => n + f.data.length, 0),
  );
  expect(lines.join('\n')).toMatch(/gallery\.alpha-a1\.bin\.br/);
  expect(lines[lines.length - 1]).toMatch(
    new RegExp(`would fetch 6 bundles.*${total} bytes`),
  );
});

it('downloads the thumbnails first so pickers fill before the models land', async () => {
  const fixture = freshPack();
  const { summary, reads } = await run(fixture);
  expect(summary.ok).toBe(true);
  expect(reads.slice(0, 2)).toEqual(['index.json', 'thumbnails.bin.br']);
  expect(summary.bytes).toBe(publishedBytes(fixture));
});

describe('remote source', () => {
  const reply = (status: number, body: string): IHttpResponse => ({
    ok: status >= 200 && status < 300,
    status,
    arrayBuffer: async () =>
      new TextEncoder().encode(body).buffer as ArrayBuffer,
  });

  it('retries a failed download with a growing wait, three tries in all', async () => {
    const waits: number[] = [];
    const urls: string[] = [];
    let calls = 0;
    const source = httpSource('https://example.invalid/pack-1/', {
      fetchImpl: async (url) => {
        urls.push(String(url));
        calls += 1;
        if (calls < 3) return reply(503, 'busy');
        return reply(200, 'bundle');
      },
      sleep: async (ms) => {
        waits.push(ms);
      },
    });
    expect((await source.read('thumbnails.bin')).toString()).toBe('bundle');
    expect(urls).toEqual(
      Array(3).fill('https://example.invalid/pack-1/thumbnails.bin'),
    );
    expect(waits).toHaveLength(2);
    expect(waits[1]).toBeGreaterThan(waits[0]);
  });

  it('gives up after three tries and names the asset', async () => {
    let calls = 0;
    const source = httpSource('https://example.invalid/pack-1', {
      fetchImpl: async () => {
        calls += 1;
        throw new Error('socket hang up');
      },
      sleep: async () => undefined,
    });
    await expect(source.read('gallery-a.bin')).rejects.toThrow(
      /gallery-a\.bin/,
    );
    expect(calls).toBe(3);
  });

  it('gives each try a time limit and retries a host that never answers', async () => {
    let calls = 0;
    const signals: (AbortSignal | null | undefined)[] = [];
    const source = httpSource('https://example.invalid/pack-1', {
      fetchImpl: (_url, init) => {
        calls += 1;
        signals.push(init.signal);
        return new Promise<IHttpResponse>(() => undefined);
      },
      sleep: async () => undefined,
      timeoutMs: 30,
    });
    await expect(source.read('thumbnails.bin')).rejects.toThrow(
      /thumbnails\.bin.*3 tries.*timed out after 30 ms/,
    );
    expect(calls).toBe(3);
    expect(signals.every((signal) => signal?.aborted)).toBe(true);
  });

  it('applies the time limit to reading the body too', async () => {
    const source = httpSource('https://example.invalid/pack-1', {
      fetchImpl: async () => ({
        ok: true,
        status: 200,
        arrayBuffer: () => new Promise<ArrayBuffer>(() => undefined),
      }),
      sleep: async () => undefined,
      timeoutMs: 30,
      tries: 2,
    });
    await expect(source.read('index.json')).rejects.toThrow(/timed out/);
  });

  it('does not retry a missing asset', async () => {
    let calls = 0;
    const source = httpSource('https://example.invalid/pack-1', {
      fetchImpl: async () => {
        calls += 1;
        return reply(404, 'nope');
      },
      sleep: async () => undefined,
    });
    await expect(source.read('index.json')).rejects.toThrow(/404/);
    expect(calls).toBe(1);
  });
});

describe('leftover and unnamed files', () => {
  const put = (fixture: IFixture, path: string, text = 'x') => {
    const file = join(fixture.dest, path);
    mkdirSync(join(file, '..'), { recursive: true });
    writeFileSync(file, text);
    return file;
  };

  it("removes a killed run's temporary files at the start of the next run", async () => {
    const fixture = freshPack();
    const gallery = put(fixture, 'miniatures/.alpha-a1.board.glb.4242.7.part');
    const mounts = put(
      fixture,
      'miniature-mounts/.trial-bravo-z.webp.99.1.part',
    );
    const outside = put(fixture, '.alpha-a1.board.glb.4242.7.part');
    const { summary, lines } = await run(fixture);
    expect(summary.ok).toBe(true);
    expect(summary.temporaryRemoved).toBe(2);
    expect(lines.join('\n')).toMatch(/removed 2 leftover temporary files/);
    expect(existsSync(gallery)).toBe(false);
    expect(existsSync(mounts)).toBe(false);
    expect(existsSync(outside)).toBe(true);
  });

  it('a dry run removes no temporary files', async () => {
    const fixture = freshPack();
    const leftover = put(fixture, 'miniatures/.bravo-b2.webp.1.1.part');
    const { summary } = await run(fixture, { dryRun: true });
    expect(summary.temporaryRemoved).toBe(0);
    expect(existsSync(leftover)).toBe(true);
  });

  it('reports files no manifest names and keeps them unless --prune', async () => {
    const fixture = freshPack();
    const stray = put(fixture, 'miniatures/retired-model.board.glb');
    const note = put(fixture, 'miniature-mounts/notes.txt');
    const weapon = put(fixture, 'miniature-weapons/retired.board.glb');
    const manifest = put(fixture, 'miniatures/manifest.json', '{}');
    const outside = put(fixture, 'other/retired-model.board.glb');
    const beside = put(fixture, 'stray.webp');

    const kept = await run(fixture);
    expect(kept.summary.ok).toBe(true);
    expect(kept.summary.unnamed).toEqual([
      'miniature-mounts/notes.txt',
      'miniature-weapons/retired.board.glb',
      'miniatures/retired-model.board.glb',
    ]);
    expect(kept.summary.pruned).toBe(0);
    expect(kept.lines.join('\n')).toMatch(
      /3 files .*not named by a manifest.*notes\.txt.*retired-model\.board\.glb.*--prune/s,
    );
    for (const path of [stray, note, weapon])
      expect(existsSync(path)).toBe(true);

    const dry = await run(fixture, { dryRun: true, prune: true });
    expect(dry.summary.pruned).toBe(0);
    for (const path of [stray, note, weapon])
      expect(existsSync(path)).toBe(true);

    const pruned = await run(fixture, { prune: true });
    expect(pruned.summary.ok).toBe(true);
    expect(pruned.summary.pruned).toBe(3);
    for (const path of [stray, note, weapon])
      expect(existsSync(path)).toBe(false);
    for (const path of [manifest, outside, beside])
      expect(existsSync(path)).toBe(true);
    expect(
      written(fixture).filter(
        (p) => !/^(other\/|stray|miniatures\/manifest)/.test(p),
      ),
    ).toEqual(allPaths(fixture));
  });

  it('never prunes a file the manifests name, even one the request skipped', async () => {
    const fixture = freshPack();
    await run(fixture);
    const { summary } = await run(fixture, {
      request: { bodies: ['bravo-b2'], thumbnails: false },
      prune: true,
    });
    expect(summary.ok).toBe(true);
    expect(summary.pruned).toBe(0);
    expect(written(fixture)).toEqual(allPaths(fixture));
  });

  it('lists at most twenty unnamed files by name', async () => {
    const fixture = freshPack();
    for (let i = 0; i < 25; i++) put(fixture, `miniatures/old-${i}.webp`);
    const { summary, lines } = await run(fixture);
    expect(summary.unnamed).toHaveLength(25);
    const report = lines.find((l) => /not named by a manifest/.test(l))!;
    expect(report).toMatch(/^25 files/);
    expect(report).toMatch(/and 5 more/);
  });
});

it('stops with the file named when a present file cannot be checked', async () => {
  const fixture = freshPack();
  mkdirSync(join(fixture.dest, 'miniatures', 'alpha-a1.board.glb'), {
    recursive: true,
  });
  const { summary, reads } = await run(fixture);
  expect(summary.ok).toBe(false);
  expect(summary.failures.join('\n')).toMatch(
    /alpha-a1\.board\.glb.*not a regular file/,
  );
  expect(reads).toEqual(['index.json']);
  expect(written(fixture)).toEqual([]);
});

describe('version 2 assembled pack fetch', () => {
  it('installs body GLBs and piece libraries from a v2 pack and downloads nothing on the second run', async () => {
    const fixture = makeV2Fixture();
    writePack(fixture);
    const first = await run(fixture);
    expect(first.summary.ok).toBe(true);
    expect(first.summary.failures).toEqual([]);
    expect(written(fixture)).toEqual(allPaths(fixture));
    expect(written(fixture)).toContain(
      'miniature-mounts/trial-alpha-bare.board.pieces.bin',
    );
    expect(written(fixture)).toContain(
      'miniature-mounts/trial-alpha-bare.studio.pieces.bin',
    );
    expectInstalledBytes(fixture);

    expectNothingFetched(await run(fixture), fixture);
  });

  it('rejects a v2 bundle containing an unknown member extension and writes nothing from it', async () => {
    const fixture = makeV2Fixture();
    writePack(fixture, {
      index: (index) => {
        index.mounts[0].files[0].path =
          'miniature-mounts/trial-alpha-bare.board.pieces.evil';
        return index;
      },
    });
    const { summary } = await run(fixture);
    expect(summary.ok).toBe(false);
    expect(summary.failures.join('\n')).toMatch(/pieces\.evil/);
    expect(written(fixture)).toEqual([]);
  });
});

test('only a full, non-dry CLI transfer removes unneeded partials', async () => {
  const fixture = freshPack();
  try {
    expect((await run(fixture)).summary.ok).toBe(true);
    const folder = join(fixture.root, 'downloads');
    mkdirSync(folder);
    const stale = join(folder, '0'.repeat(64) + '.part');
    writeFileSync(stale, 'already installed');
    const options = {
      ...bundleTransfers(folder, UNPINNED.baseUrl, {}),
      manifestRoot: fixture.manifestRoot,
      dest: fixture.dest,
      source: folderSource(fixture.pack),
      pin: UNPINNED,
      request: EVERYTHING,
      dryRun: false,
      force: false,
      prune: false,
      log: () => {},
    };
    expect((await runFetch({ ...options, dryRun: true })).ok).toBe(true);
    expect(
      (
        await runFetch({
          ...options,
          request: { bodies: null, thumbnails: true },
        })
      ).ok,
    ).toBe(true);
    expect(existsSync(stale)).toBe(true);
    expect((await runFetch(options)).ok).toBe(true);
    expect(existsSync(stale)).toBe(false);
  } finally {
    rmSync(fixture.root, { recursive: true, force: true });
  }
});
