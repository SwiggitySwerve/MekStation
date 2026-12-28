/** @jest-environment node */
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { desktopNotices } from '../desktopNotices';

const pin = {
  repository: 'example/models',
  tag: 'pack-2',
  baseUrl: 'https://example.invalid/releases/pack-2',
  index: { sha256: 'a'.repeat(64), bytes: 1 },
};

test('ships the licences and credits of the exact model release together', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'notices-'));
  const files = new Map([
    [pin.baseUrl + '/CREDITS.md', 'Credits for `pack-20`'],
    [
      'https://raw.githubusercontent.com/example/models/refs/tags/pack-2/LICENSE.md',
      'See CREDITS.md',
    ],
  ]);
  const options = {
    fetchImpl: async (url: string) =>
      new Response(files.get(url), { status: files.has(url) ? 200 : 404 }),
  };
  try {
    await expect(desktopNotices(pin, dir, options)).rejects.toThrow(
      /mismatched/,
    );
    files.set(pin.baseUrl + '/CREDITS.md', 'Credits for `pack-2`');
    await desktopNotices(pin, dir, options);
    expect(readFileSync(join(dir, 'miniatures', 'CREDITS.md'), 'utf8')).toBe(
      'Credits for `pack-2`',
    );
    expect(readFileSync(join(dir, 'miniatures', 'LICENSE.md'), 'utf8')).toBe(
      'See CREDITS.md',
    );
    for (const name of ['LICENSE', 'LICENSE.assets', 'LICENSE.code'])
      expect(readFileSync(join(dir, name), 'utf8')).toBe(
        readFileSync(name, 'utf8'),
      );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
