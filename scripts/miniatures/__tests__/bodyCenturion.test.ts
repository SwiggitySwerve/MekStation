/** @spec docs/miniature-weapon-mounts.md */
import { attachedGroups } from '../bodies/attach';
import { BODIES, brokenParts, repeatedParts } from '../bodies/build';
import { centurion } from '../bodies/centurion';
import { JOINTS } from '../bodies/centurion/legs';
import { areaOf, bounds, check } from '../bodies/measure';
import { sub, type Mesh } from '../bodies/mesh';
import { encodeStl, readTriangles } from '../bodies/stlFile';

const parts = centurion();
const select = (pattern: RegExp): Mesh =>
  parts.filter(({ name }) => pattern.test(name)).flatMap(({ mesh }) => mesh);
const box = (pattern: RegExp) => bounds(select(pattern));
const middle = (pattern: RegExp, axis: 0 | 1 | 2): number => {
  const { lo, hi } = box(pattern);
  return (lo[axis] + hi[axis]) / 2;
};
const print = encodeStl(select(/./));
const written = readTriangles(print.bytes);

/** Area of the faces that lie flat at the outermost y of the named part. */
function flatEnd(pattern: RegExp, facing: 1 | -1): number {
  const mesh = select(pattern);
  const { lo, hi } = bounds(mesh);
  const end = facing > 0 ? hi[1] : lo[1];
  return areaOf(
    mesh.filter((t) => t.every((p) => Math.abs(p[1] - end) < 1e-5)),
  );
}

describe('Centurion body', () => {
  it('rebuilds through the registry without input files or permanent guns', () => {
    const entry = BODIES.centurion;
    expect(entry).toBeDefined();
    expect(entry.inputs ?? []).toEqual([]);
    expect(select(/^WEAPON-/)).toHaveLength(0);
    expect(print.sha256).toBe(
      'e10e0f95766cf0c7261a610ccd9032818535d4a3d23ce171d4299d4a45759c17',
    );
    expect(encodeStl(entry.make(new Map()).flatMap((p) => p.mesh)).sha256).toBe(
      print.sha256,
    );
  });

  it('has one joined body of closed outward solids after STL rounding', () => {
    expect(new Set(parts.map((p) => p.name)).size).toBe(parts.length);
    expect(brokenParts(parts)).toEqual([]);
    expect(repeatedParts(parts)).toEqual([]);
    expect(check(written).open).toBe(0);
    expect(attachedGroups(written)).toHaveLength(1);
  });

  it('stands 100 high on both soles with equal legs and the left foot ahead', () => {
    expect(bounds(written).lo[2]).toBeCloseTo(0, 6);
    expect(bounds(written).hi[2]).toBeCloseTo(100, 6);
    for (const leg of ['ll', 'rl'])
      for (const end of ['heel', 'sole-left', 'sole-right', 'toe-']) {
        const sole = select(new RegExp(`^${leg}-${end}`));
        const flat = sole.filter((t) => t.every((p) => Math.abs(p[2]) < 1e-5));
        expect(areaOf(flat)).toBeGreaterThan(5);
      }
    const lengths = (s: 1 | -1): number[] => {
      const [hip, knee, ankle] = JOINTS[s];
      return [Math.hypot(...sub(hip, knee)), Math.hypot(...sub(knee, ankle))];
    };
    lengths(1).forEach((v, i) => expect(v).toBeCloseTo(lengths(-1)[i], 1));
    expect(box(/^ll-toe/).hi[1]).toBeGreaterThan(box(/^rl-toe/).hi[1] + 10);
  });

  it('keeps right-hand parts at +X and left-hand parts at -X', () => {
    const sided = parts.filter(({ name }) => /^[rl][alt]-|^[rl]l-/.test(name));
    expect(sided.length).toBeGreaterThan(200);
    const wrong = sided.filter(({ name, mesh }) => {
      const { lo, hi } = bounds(mesh);
      return (lo[0] + hi[0]) * (name.startsWith('r') ? 1 : -1) <= 0;
    });
    expect(wrong.map((p) => p.name)).toEqual([]);
  });

  it('puts the gun sleeve right, the hand and feed left, the bay beside the lens', () => {
    expect(select(/^ra-.*hand/)).toHaveLength(0);
    expect(select(/^ra-sleeve/).length).toBeGreaterThan(0);
    expect(select(/^la-(sleeve|collar)/)).toHaveLength(0);
    expect(select(/^la-hand-/).length).toBeGreaterThan(0);
    expect(select(/^rt-.*(feed|bay)/)).toHaveLength(0);
    expect(middle(/^lt-feed-/, 1)).toBeLessThan(0);
    expect(box(/^lt-bay/).hi[0]).toBeLessThan(0);
    expect(box(/^ct-panel/).lo[0]).toBeGreaterThan(0);
    // The lamp lies between the lens and the launcher bay.
    expect(middle(/^ct-frame-lamp/, 0)).toBeLessThan(
      middle(/^ct-frame-lens/, 0),
    );
  });

  it('frames the window without crossing it and crests the middle of the cap', () => {
    const glass = select(/^hd-glass/);
    expect(glass.length).toBeGreaterThan(0);
    const fixtures = parts.filter((p) =>
      /^hd-(crest|clip|hatch|frame-vent|vent|pod|chin-block)/.test(p.name),
    );
    expect(fixtures.length).toBeGreaterThan(10);
    const crossing = fixtures.filter(
      ({ mesh }) => attachedGroups([...glass, ...mesh]).length < 2,
    );
    expect(crossing.map((p) => p.name)).toEqual([]);
    expect(middle(/^hd-crest/, 0)).toBeCloseTo(0, 6);
    expect(box(/^hd-crest/).hi[2]).toBeCloseTo(100, 6);
    // The peak stands out over the glass and the cheeks leave its middle open.
    expect(box(/^hd-cap/).hi[1] - bounds(glass).hi[1]).toBeGreaterThan(2);
    const inner = select(/^hd-cheek/)
      .flat()
      .map((p) => Math.abs(p[0]));
    expect(Math.min(...inner)).toBeGreaterThan(1);
  });

  it('carries both shoulder guards at one height, wider than the helmet', () => {
    const [right, left] = [box(/^ra-guard/), box(/^la-guard/)];
    expect(right.hi[2]).toBeCloseTo(left.hi[2], 6);
    expect(right.lo[2]).toBeCloseTo(left.lo[2], 6);
    expect(right.size[0]).toBeGreaterThan(box(/^hd-cap/).size[0]);
  });

  it('ends the sleeve, the bay and the rear mount in open flat faces', () => {
    expect(flatEnd(/^ra-frame-root$/, 1)).toBeGreaterThan(40);
    expect(flatEnd(/^lt-bay-plate$/, 1)).toBeGreaterThan(80);
    expect(flatEnd(/^ct-rear-mount$/, -1)).toBeGreaterThan(20);
    // Nothing else on the unit's right arm reaches as far as that ring.
    expect(box(/^ra-(?!frame-root)/).hi[1]).toBeLessThan(
      box(/^ra-frame-root/).hi[1],
    );
  });
});
