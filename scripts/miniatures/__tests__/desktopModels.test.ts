/** @jest-environment node */
import {
  existsSync,
  readFileSync,
  rmSync,
  writeFileSync,
  mkdirSync,
  symlinkSync,
} from 'node:fs';
import { join } from 'node:path';

import { background } from '../desktopBackground';
import { createDownload, modelReader, prepareIndex } from '../desktopModels';
import { PACK_FOLDERS } from '../fetch/manifests';
import { makeFixture, writePack } from './fetchFixture.test-support';

function setup() {
  const f = makeFixture();
  const pin = {
    repository: 'example/models',
    tag: 'pack-2',
    baseUrl: 'https://example.invalid/pack-2',
    index: writePack(f),
  };
  const reads: string[] = [];
  const fetchImpl = async (url: string) => {
    const name = url.split('/').pop()!;
    reads.push(name);
    if (name === 'CREDITS.md') return new Response('Models for `pack-2`');
    if (name === 'LICENSE.md') {
      expect(url).toBe(
        'https://raw.githubusercontent.com/example/models/refs/tags/pack-2/LICENSE.md',
      );
      return new Response('Terms');
    }
    if (name.startsWith('gallery.'))
      expect(
        existsSync(
          join(
            f.dest,
            f.files.find((file) => file.path.endsWith('.webp'))!.path,
          ),
        ),
      ).toBe(true);
    return new Response(new Uint8Array(readFileSync(join(f.pack, name))));
  };
  const index = readFileSync(join(f.pack, 'index.json'));
  const options = {
    manifestRoot: f.manifestRoot,
    notices: { credits: 'Models for `pack-2`', license: 'Terms' },
    dest: f.dest,
    pin,
    index,
    http: { fetchImpl, tries: 1 },
  };
  return { f, options, reads };
}

test('offline offer, previews before bodies, resume from disk, serve only verified files and remove just the pack', async () => {
  const { f, options, reads } = setup();
  try {
    const download = await createDownload(options);
    expect(download.status().remaining).toBeGreaterThan(0);
    expect(await download.notice('license')).toBe('Terms');
    expect(await download.notice('credits')).toContain('`pack-2`');
    expect(reads).toEqual([]);
    const abort = new AbortController();
    await download.start(abort.signal, () => abort.abort());
    expect(download.status().phase).toBe('paused');
    expect(reads.filter((n) => n.endsWith('.br'))).toEqual([
      'thumbnails.bin.br',
    ]);
    const resumed = await createDownload(options);
    expect(resumed.status().phase).toBe('paused');
    await resumed.start(new AbortController().signal);
    expect(resumed.status()).toMatchObject({ phase: 'ready', remaining: 0 });
    expect(reads.filter((n) => n.endsWith('.br'))).toHaveLength(
      f.bundles.length,
    );
    expect(await resumed.notice('credits')).toContain('`pack-2`');
    expect(await resumed.notice('license')).toBe('Terms');
    const read = await modelReader(f.manifestRoot, f.dest);
    const file = f.files[0];
    expect(await read('/' + file.path)).toEqual(file.data);
    expect(await read('/miniatures/../LICENSE.md')).toBeNull();
    writeFileSync(join(f.dest, file.path), Buffer.alloc(file.data.length));
    expect(await read('/' + file.path)).toBeNull();
    const repair = await createDownload(options);
    await repair.start(new AbortController().signal);
    expect(reads.filter((n) => n.endsWith('.br'))).toHaveLength(
      f.bundles.length + 1,
    );
    await repair.remove();
    expect(await read('/' + file.path)).toBeNull();
    expect(existsSync(f.pack)).toBe(true);
    expect(await repair.notice('license')).toBe('Terms');
  } finally {
    rmSync(f.root, { recursive: true, force: true });
  }
});

test('a bad pin, no network or a redirected folder cannot install a pack', async () => {
  const { f, options } = setup();
  try {
    await expect(
      createDownload({ ...options, index: Buffer.from('wrong') }),
    ).rejects.toThrow();
    const offline = await createDownload({
      ...options,
      http: {
        tries: 1,
        fetchImpl: async () => {
          throw new Error('offline');
        },
      },
    });
    await offline.start(new AbortController().signal);
    expect(offline.status()).toMatchObject({
      phase: 'offline',
      error: expect.stringMatching(/connection/i),
    });
    mkdirSync(f.dest, { recursive: true });
    symlinkSync(f.pack, join(f.dest, 'miniatures'), 'junction');
    await expect(createDownload(options)).rejects.toThrow();
  } finally {
    rmSync(f.root, { recursive: true, force: true });
  }
});

test('the desktop serves every folder of the pack, the weapons too', async () => {
  const { f, options } = setup();
  try {
    const download = await createDownload(options);
    await download.start(new AbortController().signal);
    expect(download.status().phase).toBe('ready');
    const read = await modelReader(f.manifestRoot, f.dest);
    // The server asks the reader only for paths under this rule of its own.
    const server = readFileSync('server.js', 'utf8');
    const rule = /!\/(\^\\\/miniature.+?)\/\.test\(pathname\)/.exec(
      server,
    )?.[1];
    expect(rule).toBeDefined();
    for (const folder of PACK_FOLDERS) {
      const file = f.files.find((item) => item.path.startsWith(folder + '/'))!;
      expect(await read('/' + file.path)).toEqual(file.data);
      expect('/' + file.path).toMatch(new RegExp(rule!));
    }
  } finally {
    rmSync(f.root, { recursive: true, force: true });
  }
});

test('disk preflight runs before any network traffic', async () => {
  const { f, options, reads } = setup();
  try {
    const models = await createDownload({
      ...options,
      freeBytes: async () => 0,
    });
    await models.start(new AbortController().signal);
    expect(reads).toEqual([]);
    expect(models.status()).toMatchObject({
      phase: 'failed',
      error: expect.stringMatching(/disk/i),
    });
  } finally {
    rmSync(f.root, { recursive: true, force: true });
  }
});

test('a missing inventory recovers locally and Check Files repairs just the damaged bundle', async () => {
  const { f, options, reads } = setup();
  try {
    const installed = await createDownload(options);
    await installed.start(new AbortController().signal);
    expect(installed.status().phase).toBe('ready');
    writeFileSync(join(f.dest, 'verified.json'), 'damaged');
    reads.length = 0;
    const restart = await createDownload(options);
    expect(restart.status().phase).toBe('ready');
    expect(reads).toEqual([]);
    const file = f.files[0];
    writeFileSync(join(f.dest, file.path), Buffer.alloc(file.data.length));
    await restart.start(new AbortController().signal, undefined, true);
    expect(restart.status()).toMatchObject({
      phase: 'ready',
      checked: f.files.length - 1,
      files: f.files.length,
    });
    expect(reads).toHaveLength(1);
    expect(readFileSync(join(f.dest, file.path))).toEqual(file.data);
  } finally {
    rmSync(f.root, { recursive: true, force: true });
  }
});

test('a missing release is not reported as offline', async () => {
  const { f, options } = setup();
  try {
    const models = await createDownload({
      ...options,
      http: { fetchImpl: async () => new Response(null, { status: 404 }) },
    });
    await models.start(new AbortController().signal);
    expect(models.status()).toMatchObject({
      phase: 'failed',
      error: 'This model pack is not available.',
    });
  } finally {
    rmSync(f.root, { recursive: true, force: true });
  }
});

test('a reader discovering bad bytes invalidates the startup shortcut', async () => {
  const { f, options } = setup();
  try {
    const models = await createDownload(options);
    await models.start(new AbortController().signal);
    const file = f.files[0];
    writeFileSync(join(f.dest, file.path), Buffer.alloc(file.data.length));
    const read = await modelReader(f.manifestRoot, f.dest);
    expect(await read('/' + file.path)).toBeNull();
    expect(existsSync(join(f.dest, 'repair'))).toBe(true);
  } finally {
    rmSync(f.root, { recursive: true, force: true });
  }
});

test('an update prunes orphaned and temporary files before preflight even if delivery is paused', async () => {
  const { f, options } = setup();
  try {
    mkdirSync(join(f.dest, 'miniatures'), { recursive: true });
    mkdirSync(join(f.dest, 'downloads'), { recursive: true });
    const stale = [
      'downloads/' + 'f'.repeat(64) + '.part',
      'miniatures/missing.board.glb',
      'miniatures/.test.board.glb.123.4.part',
    ];
    for (const name of stale) writeFileSync(join(f.dest, name), 'old bytes');
    await createDownload(options);
    for (const name of stale)
      expect(existsSync(join(f.dest, name))).toBe(false);
  } finally {
    rmSync(f.root, { recursive: true, force: true });
  }
});

test('an unwritable optional inventory cannot prevent removal after restart', async () => {
  const { f, options } = setup();
  try {
    const models = await createDownload(options);
    await models.start(new AbortController().signal);
    expect(models.status().phase).toBe('ready');
    const inventory = join(f.dest, 'verified.json');
    rmSync(inventory);
    mkdirSync(inventory);
    const restarted = await createDownload(options);
    expect(restarted.status().phase).toBe('ready');
    await restarted.remove();
    expect(existsSync(f.dest)).toBe(false);
  } finally {
    rmSync(f.root, { recursive: true, force: true });
  }
});

test('a packaged app carries the notices from the pinned tag before any model download', async () => {
  const { f, options, reads } = setup();
  try {
    await prepareIndex(f.dest, options.pin, options.http);
    expect(reads).toEqual(['index.json', 'CREDITS.md', 'LICENSE.md']);
    for (const [name, text] of [
      ['CREDITS.md', options.notices.credits],
      ['LICENSE.md', options.notices.license],
    ]) {
      expect(
        readFileSync(join(f.dest, 'miniature-notices', name), 'utf8'),
      ).toBe(text);
    }
  } finally {
    rmSync(f.root, { recursive: true, force: true });
  }
});

test('an unreadable model leaves the service available for retry and removal', async () => {
  const { f, options } = setup();
  try {
    mkdirSync(join(f.dest, f.files[0].path), { recursive: true });
    const models = await createDownload(options);
    expect(models.status().phase).toBe('failed');
    await models.remove();
    expect(models.status().phase).toBe('absent');
    expect(existsSync(f.dest)).toBe(false);
  } finally {
    rmSync(f.root, { recursive: true, force: true });
  }
});

test('stopping a check restores a ready install without pausing future updates', async () => {
  const { f, options } = setup();
  try {
    const models = await createDownload(options);
    await models.start(new AbortController().signal);
    const job = await background(f.dest, models);
    expect((await job.command('verify')).phase).toBe('checking');
    expect((await job.command('cancel-check')).phase).toBe('ready');
    expect(existsSync(f.dest + '.paused')).toBe(false);
  } finally {
    rmSync(f.root, { recursive: true, force: true });
  }
});
