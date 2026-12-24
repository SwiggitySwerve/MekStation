/** @spec docs/miniature-weapon-mounts.md */
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { Vec3 } from '../bodies/mesh';

import { attachedGroups } from '../bodies/attach';
import { brokenParts, buildBody, repeatedParts } from '../bodies/build';
import { enforcer } from '../bodies/enforcer';
import { bounds, check } from '../bodies/measure';
import { encodeStl, readTriangles } from '../bodies/stlFile';

const parts = enforcer();
const mesh = parts.flatMap(({ mesh }) => mesh);
const pinned =
  'a819c7b9ccb188d9aad8955c5d646c3de03924f4a47f588933fc9499903f5353';

const boxOf = (name: string) => {
  const found = parts.filter((p) => p.name === name);
  expect([name, found.length]).toEqual([name, 1]);
  return bounds(found[0].mesh);
};
const middle = (name: string): Vec3 => {
  const { lo, hi } = boxOf(name);
  return [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2];
};

/** Parts found on one side only: +1 is the unit's right, at +X. */
const ONE_SIDED: Readonly<Record<string, 1 | -1>> = {
  'hd-lamp-housing': -1,
  'hd-lamp-bezel': -1,
  'hd-glass-lamp': -1,
  'hd-aerial-socket': -1,
  'hd-aerial': -1,
  'hd-aerial-tip': -1,
  'hd-dome-port-rim': 1,
  'rt-cooler': 1,
  'rt-cooler-grille-slats': 1,
  'lt-housing': -1,
  'lt-housing-collar': -1,
  'ct-header-button': 1,
  'ra-clamp': 1,
  'ra-tray': 1,
  'la-end-ring': -1,
  'll-thigh-port-rim': -1,
};

describe('Enforcer body', () => {
  it('keeps right-hand parts at +X and left-hand parts at -X', () => {
    const sided = parts.flatMap(({ name }) => {
      if (/^r[alt]-/.test(name)) return [{ name, side: 1 }];
      return /^l[alt]-/.test(name) ? [{ name, side: -1 }] : [];
    });
    expect(sided.length).toBeGreaterThan(150);
    expect(
      sided.filter(({ name, side }) => middle(name)[0] * side <= 0),
    ).toEqual([]);
  });

  it('has each one-sided part once, on its own side', () => {
    for (const [name, side] of Object.entries(ONE_SIDED)) {
      const { lo, hi } = boxOf(name);
      // Clear of the middle, not only centred to one side.
      expect([name, side > 0 ? lo[0] > 0 : hi[0] < 0]).toEqual([name, true]);
      // No twin across the middle, whatever it is called.
      const swap = { r: 'l', l: 'r', h: 'h', c: 'c' }[name[0]]!;
      const twin = swap + name.slice(1);
      if (twin !== name)
        expect(parts.some((part) => part.name === twin)).toBe(false);
    }
  });

  it('keeps the window bars and the lamp in front of what they cover', () => {
    const glass = boxOf('hd-glass-visor').hi[1];
    for (const side of ['right', 'left'])
      expect(boxOf('hd-bar-' + side).lo[1]).toBeGreaterThan(glass);
    expect(boxOf('hd-glass-lamp').hi[1]).toBeGreaterThan(
      boxOf('hd-lamp-housing').hi[1],
    );
  });

  it('leads with the left foot and turns the hips by four degrees', () => {
    expect(middle('ll-heel')[1] - middle('rl-heel')[1]).toBeCloseTo(19, 1);
    const [right, left] = ['right', 'left'].map((side) =>
      middle('ct-button-' + side),
    );
    const turn = Math.atan2(right[1] - left[1], right[0] - left[0]);
    // The left hip goes forward with the left foot.
    expect((turn * 180) / Math.PI).toBeCloseTo(-4, 1);
  });

  it('points both jets down and back', () => {
    for (const side of ['right', 'left']) {
      const nozzle = middle('ct-frame-jet-' + side);
      const mount = middle('ct-pack');
      expect(nozzle[1]).toBeLessThan(mount[1]);
      expect(nozzle[2]).toBeLessThan(mount[2]);
      // The outlet, the end farthest down and back, lies below and behind.
      const points = parts
        .find((p) => p.name === 'ct-frame-jet-' + side)!
        .mesh.flat();
      const last = Math.min(...points.map(([, y, z]) => y + z));
      const outlet = points.filter(([, y, z]) => y + z < last + 0.4);
      const mean = (axis: 1 | 2): number =>
        outlet.reduce((sum, p) => sum + p[axis], 0) / outlet.length;
      expect(mean(1)).toBeLessThan(nozzle[1] - 0.8);
      expect(mean(2)).toBeLessThan(nozzle[2] - 0.8);
    }
  });

  it('has closed outward shells joined into a single body after STL rounding', () => {
    expect(brokenParts(parts)).toEqual([]);
    expect(repeatedParts(parts)).toEqual([]);
    const written = readTriangles(encodeStl(mesh).bytes);
    expect(check(written).open).toBe(0);
    expect(attachedGroups(written)).toHaveLength(1);
  });

  it('stands 100 tall on every sole', () => {
    expect(bounds(mesh).lo[2]).toBeCloseTo(0, 6);
    expect(bounds(mesh).hi[2]).toBeCloseTo(100, 1);
    const soles = parts.filter(({ name }) =>
      /^[rl]l-(heel|instep|lip|spur)/.test(name),
    );
    expect(soles).toHaveLength(12);
    for (const sole of soles) expect(bounds(sole.mesh).lo[2]).toBeCloseTo(0, 6);
  });

  it('ends both arms and the belly housing in flat faces ahead, unarmed', () => {
    for (const [name, y] of [
      ['ra-frame-end', 19.7],
      ['la-frame-end', 18.85],
      ['lt-housing-collar', 14.75],
    ] as const) {
      const end = parts.find((p) => p.name === name)!.mesh;
      const face = end.filter((t) => t.every((p) => Math.abs(p[1] - y) < 1e-6));
      expect(face.length).toBeGreaterThan(5);
    }
    expect(parts.some((p) => p.name.startsWith('WEAPON-'))).toBe(false);
  });

  it('writes the pinned geometry from the registered builder without a print', () => {
    const dir = mkdtempSync(join(tmpdir(), 'body-'));
    try {
      const file = join(dir, 'Enforcer.stl');
      expect(JSON.parse(buildBody('enforcer', file)).sha256).toBe(pinned);
      expect(readFileSync(file).equals(encodeStl(mesh).bytes)).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
