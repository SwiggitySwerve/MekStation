/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { galleryEvidence } from '../gallery/evidence';

describe('gallery evidence ownership', () => {
  const out = mkdtempSync(join(tmpdir(), 'gallery-evidence-'));
  afterAll(() => rmSync(out, { recursive: true, force: true }));
  it('compares the complete output, including stale and missing candidates or PNGs, without overwriting any file', () => {
    const files = [
      ['candidates/a.json', 'json'],
      ['sheets/a.board.png', Buffer.from([0, 1, 2])],
      ['review.html', 'html'],
    ] as const;
    const run = (check: boolean) => {
      const target = galleryEvidence({ out, views: true, check });
      for (const [file, content] of files) target.emit(file, content);
      target.finish();
    };
    run(false);
    expect(() => run(false)).toThrow(/empty/);
    expect(() => run(true)).not.toThrow();
    const extra = join(out, 'candidates', 'extra.json');
    writeFileSync(extra, 'orphan');
    expect(() => run(true)).toThrow(/stale.*extra/i);
    expect(readFileSync(extra, 'utf8')).toBe('orphan');
    rmSync(extra);
    writeFileSync(join(out, 'sheets', 'a.board.png'), Buffer.from([0, 1, 3]));
    expect(() => run(true)).toThrow(/stale.*board/i);
    rmSync(join(out, 'sheets', 'a.board.png'));
    expect(() => run(true)).toThrow(/missing.*board/i);
  });
  it('refuses a path outside its destination even when a file name is malformed', () => {
    const target = galleryEvidence({ out, views: true, check: true });
    expect(() => target.emit('../wrong.json', '')).toThrow(/outside/);
  });
});
