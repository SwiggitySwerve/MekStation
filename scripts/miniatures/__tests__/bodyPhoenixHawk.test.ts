/** @spec docs/miniature-weapon-mounts.md */
import { attachedGroups } from '../bodies/attach';
import { BODIES, brokenParts, repeatedParts } from '../bodies/build';
import { bounds, check } from '../bodies/measure';
import { cross, dot, sub, type Mesh } from '../bodies/mesh';
import { phoenixHawk } from '../bodies/phoenixhawk';
import { stance } from '../bodies/phoenixhawk/legs';
import { encodeStl, readTriangles } from '../bodies/stlFile';

const parts = phoenixHawk();
const select = (pattern: RegExp): Mesh =>
  parts.filter(({ name }) => pattern.test(name)).flatMap(({ mesh }) => mesh);
const print = encodeStl(select(/./));
const written = readTriangles(print.bytes);

describe('Phoenix Hawk body', () => {
  it('rebuilds through the registry without input files or permanent guns', () => {
    const entry = BODIES.phoenixhawk;
    expect(entry).toBeDefined();
    expect(print.sha256).toBe(
      '2454adf4df6cec428531ed32ddae04e4984800344b53f663384ce1a507c55221',
    );
    expect(entry.inputs ?? []).toEqual([]);
    expect(select(/^WEAPON-/)).toHaveLength(0);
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
  it('stands 100 high with a planted toe on both sides, including the raised heel', () => {
    expect(bounds(written).lo[2]).toBeCloseTo(0, 6);
    expect(bounds(written).hi[2]).toBeCloseTo(100, 6);
    for (const leg of ['ll', 'rl']) {
      const toe = readTriangles(
        encodeStl(select(new RegExp('^' + leg + '-toe'))).bytes,
      );
      const contact = toe
        .filter((t) => t.every((p) => Math.abs(p[2]) < 1e-5))
        .reduce(
          (sum, [a, b, c]) => sum - cross(sub(b, a), sub(c, a))[2] / 2,
          0,
        );
      expect(contact).toBeGreaterThan(5);
    }
    expect(bounds(select(/^rl-instep/)).lo[2]).toBeGreaterThan(3);
    const distances = (side: 1 | -1) => {
      const { hip, knee, ankle } = stance(side);
      return [Math.hypot(...sub(hip, knee)), Math.hypot(...sub(knee, ankle))];
    };
    distances(1).forEach((v, i) => expect(v).toBeCloseTo(distances(-1)[i], 6));
    expect(stance(-1).ankle[1]).toBeGreaterThan(stance(1).ankle[1]);
  });
  it('keeps the light, hinges and both aerial pairs clear of the glass', () => {
    const glass = select(/^hd-glass/);
    expect(glass.length).toBeGreaterThan(0);
    const fixtures = parts.filter((p) =>
      /^hd-(aerial|forelight|hinge)/.test(p.name),
    );
    expect(fixtures).toHaveLength(7);
    const crossings = fixtures.filter(
      ({ mesh }) => attachedGroups([...glass, ...mesh]).length < 2,
    );
    expect(crossings.map((p) => p.name)).toEqual([]);
  });
  it('keeps the raised right grip, low left hand and paired swept exhaust banks', () => {
    for (const prefix of ['ra', 'la'])
      expect(
        select(new RegExp('^' + prefix + '-frame-hand-palm')).length,
      ).toBeGreaterThan(0);
    expect(bounds(select(/^ra-frame-hand/)).lo[2]).toBeGreaterThan(55);
    expect(bounds(select(/^la-frame-hand/)).hi[2]).toBeLessThan(54);
    for (const side of ['lt', 'rt']) {
      const nozzles = parts.filter((p) =>
        p.name.startsWith(side + '-frame-exhaust-'),
      );
      expect(nozzles).toHaveLength(3);
      for (const { mesh } of nozzles) {
        // A complete planar lip perpendicular to the down-and-aft thrust axis.
        const axial = mesh
          .flat()
          .map((p) => dot(p, [0, -0.5, -Math.sqrt(0.75)]));
        const last = Math.max(...axial);
        const lip = mesh.filter((t) =>
          t.every(
            (p) => Math.abs(dot(p, [0, -0.5, -Math.sqrt(0.75)]) - last) < 1e-5,
          ),
        );
        expect(lip.length).toBeGreaterThanOrEqual(32);
      }
      expect(
        parts.filter((p) => p.name.startsWith(side + '-frame-intake-rib-'))
          .length,
      ).toBeGreaterThan(4);
    }
    expect(bounds(select(/^hd-glass/)).size[0]).toBeGreaterThan(8);
  });
});
