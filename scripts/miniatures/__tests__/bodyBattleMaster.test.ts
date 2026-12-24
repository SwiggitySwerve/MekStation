/** @spec docs/miniature-weapon-mounts.md */
import { attachedGroups } from '../bodies/attach';
import { battlemaster } from '../bodies/battlemaster';
import { BODIES, brokenParts, repeatedParts } from '../bodies/build';
import { bounds, check } from '../bodies/measure';
import { cross, dot, sub, unit, type Mesh, type Vec3 } from '../bodies/mesh';
import { encodeStl, readTriangles } from '../bodies/stlFile';

const parts = battlemaster();
const select = (pattern: RegExp): Mesh =>
  parts.filter(({ name }) => pattern.test(name)).flatMap(({ mesh }) => mesh);
const print = encodeStl(select(/./));
const written = readTriangles(print.bytes);

/** Bounds of the part's flat face that looks along `out`. */
function face(pattern: RegExp, out: Vec3): ReturnType<typeof bounds> {
  const mesh = select(pattern).filter(
    ([a, b, c]) => dot(unit(cross(sub(b, a), sub(c, a))), out) > 0.999,
  );
  const reach = Math.max(...mesh.flat().map((p) => dot(p, out)));
  return bounds(mesh.filter(([a]) => dot(a, out) > reach - 0.02));
}

describe('BattleMaster body', () => {
  it('rebuilds through the registry without input files or permanent guns', () => {
    const entry = BODIES.battlemaster;
    expect(entry).toBeDefined();
    expect(entry.inputs ?? []).toEqual([]);
    expect(select(/^WEAPON-/)).toHaveLength(0);
    expect(encodeStl(entry.make(new Map()).flatMap((p) => p.mesh)).sha256).toBe(
      print.sha256,
    );
  });

  it('is one joined body of closed solids after STL rounding', () => {
    expect(new Set(parts.map((p) => p.name)).size).toBe(parts.length);
    expect(brokenParts(parts)).toEqual([]);
    expect(repeatedParts(parts)).toEqual([]);
    expect(check(written).open).toBe(0);
    expect(attachedGroups(written)).toHaveLength(1);
  });

  it('names every part for its section and keeps the sides apart', () => {
    const sections = new Set(parts.map(({ name }) => name.slice(0, 3)));
    expect([...sections].sort()).toEqual(
      ['ct-', 'hd-', 'la-', 'll-', 'lt-', 'ra-', 'rl-', 'rt-'].sort(),
    );
    const wrong = parts.filter(({ name, mesh }) => {
      const { lo, hi } = bounds(mesh);
      const side = { r: 1, l: -1 }[name[0]] ?? 0;
      return side * (lo[0] + hi[0]) < 0;
    });
    expect(wrong.map(({ name }) => name)).toEqual([]);
  });

  it('stands about 100 high on two flat feet, the left one ahead', () => {
    const { lo, hi } = bounds(written);
    expect(lo[2]).toBeCloseTo(0, 6);
    expect(Math.abs(hi[2] - 100)).toBeLessThan(0.01);
    for (const leg of ['ll', 'rl'])
      for (const end of ['toes', 'heel'])
        expect(
          bounds(select(new RegExp(`^${leg}-foot-${end}`))).lo[2],
        ).toBeLessThan(0.01);
    expect(bounds(select(/^ll-foot-toes/)).hi[1]).toBeGreaterThan(
      bounds(select(/^rl-foot-toes/)).hi[1] + 8,
    );
  });

  it('keeps the launcher box on the left with a mouth that takes a six rack', () => {
    const box = bounds(select(/^lt-rack/));
    expect(box.hi[0]).toBeLessThan(0);
    expect(box.hi[2]).toBeGreaterThan(94);
    // A six rack on its side, two tubes wide and three high.
    const hatch = face(/^lt-hatch-middle/, [0, 1, 0]);
    const leaves = bounds(select(/^lt-hatch-(upper|middle|lower)/));
    expect(leaves.size[0]).toBeGreaterThan(6.5);
    expect(leaves.size[2]).toBeGreaterThan(9.1);
    // The mouth is sunken: its frame stands in front of the hatch.
    expect(bounds(select(/^lt-rack-rim/)).hi[1]).toBeGreaterThan(
      hatch.hi[1] + 0.5,
    );
  });

  it.each(['rt', 'lt'])('has flat walls for two lasers on side %s', (side) => {
    // In percent of the height a chest laser is 6.6 wide and 5.4 high.
    const walls = ['bay', 'wall'].map((part) =>
      face(new RegExp(`^${side}-${part}$`), [0, 1, 0]),
    );
    for (const { lo, hi, size } of walls) {
      expect(size[0]).toBeGreaterThan(5);
      expect(size[2]).toBeGreaterThan(5.4);
      expect(hi[1]).toBeCloseTo(5.2, 1);
      const glass = bounds(select(/^hd-glass/));
      expect(Math.min(Math.abs(lo[0]), Math.abs(hi[0]))).toBeGreaterThan(
        glass.hi[0],
      );
    }
    const across = walls.flatMap(({ lo, hi }) => [lo[0], hi[0]]);
    expect(Math.max(...across) - Math.min(...across)).toBeGreaterThan(12);
  });

  it('gives the right fist an upright front for a handheld gun', () => {
    const knuckles = face(/^ra-.*finger/, [0, 1, 0]);
    expect(knuckles.size[0]).toBeGreaterThan(5.5);
    expect(knuckles.size[2]).toBeGreaterThan(6.6);
  });
});
