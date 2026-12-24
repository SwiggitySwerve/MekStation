/** @spec docs/miniature-weapon-mounts.md */
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { attachedGroups } from '../bodies/attach';
import { brokenParts, buildBody, repeatedParts } from '../bodies/build';
import { bounds, check } from '../bodies/measure';
import { spider } from '../bodies/spider';
import { encodeStl, readTriangles } from '../bodies/stlFile';

const parts = spider();
const mesh = parts.flatMap(({ mesh }) => mesh);
const pinned =
  '3f9f6a0ac1b52d693d23712ad8a48cb5cb9069c7a559c903779b546b5320fac5';

describe('Spider body', () => {
  it('has closed outward shells joined into a single body after STL rounding', () => {
    expect(brokenParts(parts)).toEqual([]);
    expect(repeatedParts(parts)).toEqual([]);
    const written = readTriangles(encodeStl(mesh).bytes);
    expect(check(written).open).toBe(0);
    expect(attachedGroups(written)).toHaveLength(1);
  });

  it('stands 100 tall with both heels, spurs and all toe segments grounded', () => {
    expect(bounds(mesh).hi[2]).toBeCloseTo(100, 6);
    const soles = parts.filter(({ name }) =>
      /^(rl|ll)-(heel|spur|toe-)/.test(name),
    );
    expect(soles).toHaveLength(12);
    for (const sole of soles) expect(bounds(sole.mesh).lo[2]).toBeCloseTo(0, 6);
  });

  it('leaves a centred, unarmed socket for the twin lasers', () => {
    const socket = parts.find((p) => p.name === 'ct-socket')!;
    const { lo, hi } = bounds(socket.mesh);
    expect(lo[0] + hi[0]).toBeCloseTo(0, 6);
    expect(hi[1]).toBeGreaterThan(19);
    expect(parts.some((p) => p.name.startsWith('WEAPON-'))).toBe(false);
  });

  it('writes the pinned geometry from the registered builder without a print', () => {
    const dir = mkdtempSync(join(tmpdir(), 'body-'));
    try {
      const file = join(dir, 'Spider.stl');
      expect(JSON.parse(buildBody('spider', file)).sha256).toBe(pinned);
      expect(readFileSync(file).equals(encodeStl(mesh).bytes)).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
