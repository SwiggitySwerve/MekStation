/** @spec docs/miniature-weapon-mounts.md */
import { attachedGroups } from '../bodies/attach';
import { BODIES, brokenParts, repeatedParts } from '../bodies/build';
import { griffin } from '../bodies/griffin';
import { bounds, check } from '../bodies/measure';
import { cross, dot, sub, unit, type Mesh } from '../bodies/mesh';
import { encodeStl, readTriangles } from '../bodies/stlFile';

const parts = griffin();
const mesh = parts.flatMap((p) => p.mesh);
const group = (pattern: RegExp): Mesh =>
  parts.filter((p) => pattern.test(p.name)).flatMap((p) => p.mesh);

describe('Griffin body', () => {
  it('survives STL rounding as one connected body of outward closed shells', () => {
    expect(brokenParts(parts)).toEqual([]);
    expect(repeatedParts(parts)).toEqual([]);
    const rounded = readTriangles(encodeStl(mesh).bytes);
    expect(check(rounded).open).toBe(0);
    expect(attachedGroups(rounded)).toHaveLength(1);
  });
  it('plants both heels and both split toes and keeps the left leg forward', () => {
    expect(bounds(mesh).hi[2]).toBeCloseTo(100, 6);
    for (const s of ['r', 'l']) {
      for (const p of ['toe', 'heel'])
        expect(
          bounds(group(new RegExp('^' + s + 'l-' + p + '$'))).lo[2],
        ).toBeCloseTo(0, 6);
    }
    expect(bounds(group(/^ll-toe$/)).lo[1]).toBeGreaterThan(
      bounds(group(/^rl-toe$/)).hi[1],
    );
  });
  it('keeps the canopy inside the shoulders and the firing hand above the loose hand', () => {
    const helmet = bounds(group(/^hd-shell$/));
    for (const s of ['r', 'l']) {
      const shield = bounds(group(new RegExp('^' + s + 'a-(shield|roof)$')));
      expect(shield.size[2] / helmet.size[2]).toBeCloseTo(1.7, 1);
      expect(
        Math.min(Math.abs(shield.lo[0]), Math.abs(shield.hi[0])),
      ).toBeGreaterThan(helmet.size[0] / 2);
    }
    expect(bounds(group(/^ra-frame-hand/)).lo[2]).toBeGreaterThan(
      bounds(group(/^la-frame-hand/)).lo[2] + 8,
    );
    expect(parts.some((p) => p.name.startsWith('WEAPON-'))).toBe(false);
  });
  it('keeps every part on its own side', () => {
    for (const { name, mesh: part } of parts) {
      const side = /^r[atl]-/.test(name) ? 1 : /^l[atl]-/.test(name) ? -1 : 0;
      if (!side) continue;
      const { lo, hi } = bounds(part);
      expect([name, side * (lo[0] + hi[0]) > 0]).toEqual([name, true]);
    }
    expect(bounds(group(/^hd-right-probe$/)).lo[0]).toBeGreaterThan(0);
    expect(bounds(group(/^lt-collar$/)).hi[0]).toBeLessThan(0);
  });
  it('keeps the canopy fittings clear of all four panes', () => {
    const glass = group(/^hd-.*-glass$/);
    expect(attachedGroups(glass)).toHaveLength(4);
    const crossings = parts
      .filter(
        (p) =>
          /^hd-.*(probe|crest|intake|bearing|mast|aerial)$/.test(p.name) &&
          attachedGroups([...glass, ...p.mesh]).length <
            4 + attachedGroups(p.mesh).length,
      )
      .map((p) => p.name);
    expect(crossings).toEqual([]);
  });
  it('puts five open exhaust faces on the aft slopes with downward thrust', () => {
    const outlets = parts.filter((p) => p.name.endsWith('-frame-throat'));
    expect(outlets).toHaveLength(5);
    for (const outlet of outlets) {
      const normal = [0, -Math.SQRT1_2, -Math.SQRT1_2] as const;
      // The broad opening sets the thrust direction, not its narrow bevel.
      const faces = outlet.mesh
        .map(([a, b, c]) => cross(sub(b, a), sub(c, a)))
        .filter((n) => unit(n)[1] < -0.5)
        .sort((a, b) => dot(b, b) - dot(a, a));
      expect(dot(unit(faces[0]), normal)).toBeGreaterThan(0.99);
    }
  });
  it('builds the same unarmed body from the registry without a source file', () => {
    const registered = BODIES.griffin.make(new Map()).flatMap((p) => p.mesh);
    expect(encodeStl(registered).sha256).toBe(
      '6ba6bab7396d3a58afad5271730ab555996cc8b53d950915c5c549f0bf538345',
    );
  });
});
