/**
 * The Shadow Hawk is our own geometry, so these build it: nothing downloaded
 * or installed is needed.
 */
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';

import { attachedGroups } from '../bodies/attach';
import { brokenParts, buildBody } from '../bodies/build';
import { bounds, check, shells } from '../bodies/measure';
import { shadowHawk } from '../bodies/shadowhawk';
import { encodeStl, readTriangles } from '../bodies/stlFile';

const PINNED =
  '15ab5b13623860f4dab6a3762069aa7ae24ba4c15625c56754fc6cc7cb2bdae7';
const parts = shadowHawk();
const mesh = parts.flatMap((p) => p.mesh);

describe('Shadow Hawk body', () => {
  it('is made only of closed, outward-facing shells', () => {
    expect(brokenParts(parts)).toEqual([]);
    expect(check(mesh).open).toBe(0);
    expect(check(mesh).volume).toBeGreaterThan(0);
  });

  it('stands 100 tall with its feet on the ground', () => {
    expect(bounds(mesh).lo[2]).toBeCloseTo(0, 6);
    expect(bounds(mesh).hi[2]).toBeCloseTo(100, 6);
  });

  it('holds together as one body', () => {
    expect(attachedGroups(mesh)).toHaveLength(1);
  });

  // The forearm lasers are left out on purpose. A gun sculpted there would
  // make the gallery fit that one seat to it (longer guns cut short, inner
  // rings widened), so the two arms would draw different guns. Both are plain
  // sockets, and the stock laser is drawn into one like any other gun.
  it('keeps each sculpted stock weapon a separate part the fitter can lift out', () => {
    const weapons = parts.filter(({ name }) => name.startsWith('WEAPON-'));
    expect(weapons.map(({ name }) => name).sort()).toEqual([
      'WEAPON-ac5',
      'WEAPON-lrm5',
      'WEAPON-srm2',
    ]);
    // Read back from the STL, where the names are gone: each gun must still be
    // one shell that shares no vertex with the rest of the body.
    const reread = (m: typeof mesh) =>
      shells(readTriangles(encodeStl(m).bytes)).map((shell) => shell.mesh);
    const body = reread(mesh);
    const separate = weapons.filter((weapon) => {
      const own = reread(weapon.mesh);
      return (
        own.length === 1 &&
        body.some((shell) => isDeepStrictEqual(shell, own[0]))
      );
    });
    expect(separate).toEqual(weapons);
  });

  // A change to a shared helper must not alter this body unnoticed.
  it('writes the same, pinned bytes on every build', () => {
    const dir = mkdtempSync(join(tmpdir(), 'body-'));
    try {
      const paths = ['first.stl', 'second.stl'].map((name) => join(dir, name));
      for (const path of paths)
        expect(JSON.parse(buildBody('shadowhawk', path)).sha256).toBe(PINNED);
      expect(readFileSync(paths[0]).equals(readFileSync(paths[1]))).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
