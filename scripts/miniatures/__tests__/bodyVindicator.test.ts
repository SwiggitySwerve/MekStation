/** @spec docs/miniature-weapon-mounts.md */
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { insideOf } from '../bodies/attach';
import { buildBody } from '../bodies/build';
import { areaOf, bounds, check } from '../bodies/measure';
import { cross, sub, unit, type Mesh, type Vec3 } from '../bodies/mesh';
import { encodeStl, readTriangles } from '../bodies/stlFile';
import { vindicator } from '../bodies/vindicator';

const parts = vindicator();
const mesh = parts.flatMap((part) => part.mesh);
const pinned =
  'c502c9fb1c65a5d9304a49327df9fd1de96852f5932fb8c1b88939a170c503e8';

const meshOf = (name: string): Mesh => {
  const found = parts.filter((part) => part.name === name);
  expect(found.map((part) => part.name)).toEqual([name]);
  return found[0].mesh;
};
const middle = (of: Mesh): Vec3 => {
  const { lo, hi } = bounds(of);
  return [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2];
};
const normal = ([a, b, c]: Mesh[number]): Vec3 =>
  unit(cross(sub(b, a), sub(c, a)));
/** Area of the faces turned within the given angle of straight ahead. */
const ahead = (of: Mesh, degrees: number): number =>
  areaOf(of.filter((t) => normal(t)[1] > Math.cos((degrees * Math.PI) / 180)));
/** Corners and points along the edges of every triangle. */
const samples = (of: Mesh): Vec3[] =>
  of.flatMap((t) =>
    t.flatMap((a, i) =>
      [0, 0.25, 0.5, 0.75].map((k): Vec3 => {
        const b = t[(i + 1) % 3];
        return [0, 1, 2].map((j) => a[j] + (b[j] - a[j]) * k) as Vec3;
      }),
    ),
  );

describe('Vindicator body', () => {
  it('has every section, each part once and no weapon', () => {
    const names = parts.map(({ name }) => name);
    expect(new Set(names).size).toBe(names.length);
    expect([...new Set(names.map((name) => name.slice(0, 3)))].sort()).toEqual([
      'ct-',
      'hd-',
      'la-',
      'll-',
      'lt-',
      'ra-',
      'rl-',
      'rt-',
    ]);
    expect(names.filter((name) => /WEAPON/i.test(name))).toEqual([]);
  });

  it('keeps right parts on the right and left parts on the left', () => {
    for (const { name, mesh: of } of parts) {
      const side = /^r[tal]-/.test(name) ? 1 : /^l[tal]-/.test(name) ? -1 : 0;
      if (side) expect([name, middle(of)[0] * side > 0]).toEqual([name, true]);
    }
  });

  it('carries each one-sided part on its own side', () => {
    const at = (name: string) => middle(meshOf(name))[0];
    // Chest panel, gun housing and block on the right.
    expect(at('ct-chest-panel')).toBeGreaterThan(1);
    expect(at('ra-housing')).toBeGreaterThan(20);
    expect(at('ra-breech')).toBeGreaterThan(20);
    // Lens pod, belly panel, hatch, door, gun case and hand on the left.
    expect(at('hd-pod')).toBeLessThan(-6);
    expect(at('hd-pod-bracket')).toBeLessThan(-6);
    expect(at('hd-lens-housing')).toBeLessThan(-6);
    expect(at('ct-belly-panel')).toBeLessThan(-2);
    expect(at('lt-hatch')).toBeLessThan(-8);
    expect(at('lt-door')).toBeLessThan(at('lt-hatch') - 4);
    expect(at('la-case')).toBeLessThan(-30);
    const hands = parts.filter(({ name }) => name.includes('hand-'));
    expect(hands.length).toBeGreaterThan(4);
    for (const { name } of hands) expect(name).toMatch(/^la-/);
  });

  it('ends the right arm in an open eight-sided face for the main weapon', () => {
    const plate = meshOf('ra-muzzle-face');
    const face = bounds(plate);
    expect(ahead(plate, 1)).toBeGreaterThan(60);
    const front = plate.flat().filter((p) => p[1] > face.hi[1] - 1e-6);
    expect(
      new Set(front.map((p) => `${p[0].toFixed(3)},${p[2].toFixed(3)}`)).size,
    ).toBe(8);
    const inFront = parts.filter(({ name, mesh: of }) => {
      const b = bounds(of);
      return (
        name !== 'ra-muzzle-ring' &&
        b.hi[1] > face.hi[1] + 0.01 &&
        [0, 2].every((k) => b.lo[k] < face.hi[k] && b.hi[k] > face.lo[k])
      );
    });
    expect(inFront.map(({ name }) => name)).toEqual([]);
  });

  it('has flat faces turned ahead for the other weapons', () => {
    for (const [name, area] of [
      ['lt-hatch', 30],
      ['rt-chest', 40],
      ['ct-chest', 90],
      ['la-case-face', 14],
      ['rl-thigh-front', 30],
      ['ll-thigh-front', 30],
      ['rl-shin', 25],
      ['ll-shin', 25],
    ] as const)
      expect([name, ahead(meshOf(name), 33) > area]).toEqual([name, true]);
  });

  it('lets nothing that is attached to the head pass through the glass', () => {
    const glass = parts.filter(({ name }) => name.includes('glass'));
    expect(glass.map(({ name }) => name)).toEqual(['hd-glass-visor']);
    const inGlass = insideOf(glass[0].mesh);
    const glassPoints = samples(glass[0].mesh);
    const attached = parts.filter(({ name }) =>
      /^hd-(pod|lens|aerial|clip|frame-(lens|pod|aerial|port))/.test(name),
    );
    expect(attached.length).toBeGreaterThan(12);
    const through = attached.filter(({ mesh: of }) => {
      const inPart = insideOf(of);
      return samples(of).some(inGlass) || glassPoints.some(inPart);
    });
    expect(through.map(({ name }) => name)).toEqual([]);
  });

  it('stands 100 tall on both soles, right foot ahead, hips turned left', () => {
    const { lo, hi } = bounds(mesh);
    expect(lo[2]).toBeCloseTo(0, 3);
    expect(hi[2]).toBeCloseTo(100, 2);
    for (const name of ['rl-sole', 'll-sole']) {
      const flat = meshOf(name).filter((t) =>
        t.every((p) => Math.abs(p[2]) < 1e-6),
      );
      expect(areaOf(flat)).toBeGreaterThan(150);
    }
    const lead = middle(meshOf('rl-sole'))[1] - middle(meshOf('ll-sole'))[1];
    expect(lead).toBeGreaterThan(30);
    expect(lead).toBeLessThan(40);
    // The line through both hip joints, against the shoulder line.
    const [r, l] = ['rl-frame-hip', 'll-frame-hip'].map((name) =>
      middle(meshOf(name)),
    );
    const turn = (Math.atan2(r[1] - l[1], r[0] - l[0]) * 180) / Math.PI;
    expect(turn).toBeCloseTo(9, 1);
  });

  // The builder also refuses open or repeated parts and loose pieces.
  it('writes the pinned geometry from the registered builder without a print', () => {
    const dir = mkdtempSync(join(tmpdir(), 'body-'));
    try {
      const file = join(dir, 'Vindicator.stl');
      expect(JSON.parse(buildBody('vindicator', file)).sha256).toBe(pinned);
      const bytes = readFileSync(file);
      expect(bytes.equals(encodeStl(mesh).bytes)).toBe(true);
      expect(check(readTriangles(bytes)).open).toBe(0);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
