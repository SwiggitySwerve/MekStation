/** @spec docs/miniature-weapon-mounts.md */
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { attachedGroups } from '../bodies/attach';
import { brokenParts, buildBody, repeatedParts } from '../bodies/build';
import { crusader } from '../bodies/crusader';
import { areaOf, bounds, check } from '../bodies/measure';
import { cross, sub, unit, type Triangle, type Vec3 } from '../bodies/mesh';
import { encodeStl, readTriangles } from '../bodies/stlFile';

const parts = crusader();
const mesh = parts.flatMap(({ mesh }) => mesh);
const pinned =
  '4243bb258b84457e71b222750346b2aad99516c38a28db357eaff9215a14a265';
const named = (name: string) => parts.find((p) => p.name === name)!.mesh;

/** X where a line along X through (y, z) meets a triangle, if it does. */
function crossing([a, b, c]: Triangle, y: number, z: number): number | null {
  const area = (p: Vec3, q: Vec3, [r, s]: [number, number]): number =>
    (q[1] - p[1]) * (s - p[2]) - (q[2] - p[2]) * (r - p[1]);
  const whole = area(a, b, [c[1], c[2]]);
  if (Math.abs(whole) < 1e-9) return null;
  const u = area(b, c, [y, z]) / whole;
  const v = area(c, a, [y, z]) / whole;
  const w = 1 - u - v;
  return Math.min(u, v, w) < 0 ? null : u * a[0] + v * b[0] + w * c[0];
}

/** The share of a round joint that is seen from straight outboard. */
function exposed(prefix: string, joint: string): number {
  const out = prefix[0] === 'r' ? 1 : -1;
  const own = named(prefix + joint);
  const { lo, hi } = bounds(own);
  const [cy, cz] = [(lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2];
  const reach = (hi[2] - lo[2]) / 2;
  const others = parts
    .filter(
      ({ name }) =>
        name.startsWith(prefix) &&
        name !== prefix + joint &&
        !name.startsWith(prefix + 'frame-'),
    )
    .flatMap((p) => p.mesh);
  const face = Math.max(lo[0] * out, hi[0] * out);
  let seen = 0;
  let all = 0;
  for (let i = -8; i <= 8; i++)
    for (let j = -8; j <= 8; j++) {
      if (Math.hypot(i, j) > 8) continue;
      const [y, z] = [cy + (i * reach) / 9, cz + (j * reach) / 9];
      all++;
      if (
        !others.some((t) => {
          const x = crossing(t, y, z);
          return x !== null && x * out > face - 0.8;
        })
      )
        seen++;
    }
  return seen / all;
}

/** Area of a part's faces within about two degrees of a direction. */
const flat = (name: string, dir: Vec3): number =>
  areaOf(
    named(name).filter(([a, b, c]) => {
      const n = unit(cross(sub(b, a), sub(c, a)));
      return n[0] * dir[0] + n[1] * dir[1] + n[2] * dir[2] > 0.9995;
    }),
  );

describe('Crusader body', () => {
  it('has closed outward shells joined into a single body after STL rounding', () => {
    expect(brokenParts(parts)).toEqual([]);
    expect(repeatedParts(parts)).toEqual([]);
    const written = readTriangles(encodeStl(mesh).bytes);
    expect(check(written).open).toBe(0);
    expect(attachedGroups(written)).toHaveLength(1);
  });

  it('stands 100 tall with both heels and both toes on the ground', () => {
    expect(bounds(mesh).lo[2]).toBeCloseTo(0, 6);
    expect(bounds(mesh).hi[2]).toBeCloseTo(100, 6);
    for (const sole of ['rl-heel', 'rl-toe', 'll-heel', 'll-toe'])
      expect(bounds(named(sole)).lo[2]).toBeCloseTo(0, 6);
  });

  it('keeps every elbow, knee and ankle pivot in view from the side', () => {
    for (const side of ['r', 'l']) {
      expect(exposed(side + 'a-', 'elbow-hub-outer')).toBeGreaterThan(0.95);
      expect(exposed(side + 'l-', 'knee-hub-outer')).toBeGreaterThan(0.9);
      expect(exposed(side + 'l-', 'frame-ankle')).toBeGreaterThan(0.75);
    }
  });

  it('stands the breastplates out over a narrower belly', () => {
    const breast = bounds(named('rt-breast'));
    const belly = bounds(named('ct-keel'));
    expect(breast.hi[1] - belly.hi[1]).toBeGreaterThan(3);
    expect(breast.hi[0]).toBeGreaterThan(2.5 * belly.hi[0]);
  });

  it('lists the standing part before everything that turns on the waist', () => {
    const turning = parts.map(({ name }) => /^(hd|rt|lt|ra|la)-/.test(name));
    const legs = parts.map(({ name }) => /^(rl|ll)-/.test(name));
    expect(legs.lastIndexOf(true)).toBeLessThan(turning.indexOf(true));
  });

  it('leaves square faces for the forearm launchers and the hip racks', () => {
    for (const side of ['r', 'l']) {
      expect(flat(side + 'a-muzzle', [0, 1, 0])).toBeGreaterThan(110);
      expect(flat(side + 'l-pod-face', [0, 1, 0])).toBeGreaterThan(60);
    }
    expect(parts.some((p) => p.name.startsWith('WEAPON-'))).toBe(false);
  });

  it('writes the pinned geometry from the registered builder without a print', () => {
    const dir = mkdtempSync(join(tmpdir(), 'body-'));
    try {
      const file = join(dir, 'Crusader.stl');
      expect(JSON.parse(buildBody('crusader', file)).sha256).toBe(pinned);
      expect(readFileSync(file).equals(encodeStl(mesh).bytes)).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
