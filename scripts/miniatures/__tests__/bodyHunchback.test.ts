/** @spec docs/miniature-weapon-mounts.md */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { attachedGroups } from '../bodies/attach';
import { brokenParts, buildBody, repeatedParts } from '../bodies/build';
import { hunchback } from '../bodies/hunchback';
import { hunchbackBody } from '../bodies/hunchback/finishes';
import { stance } from '../bodies/hunchback/legs';
import list from '../bodies/hunchback/parts.json';
import { areaOf, bounds, check } from '../bodies/measure';
import { cross, sub, unit, type Mesh, type Vec3 } from '../bodies/mesh';
import { encodeStl, readTriangles } from '../bodies/stlFile';
import { enumerateShells } from '../sourceShells';
import { readStl } from '../stl';

const parts = hunchback();
const mesh = parts.flatMap((part) => part.mesh);
const pinned =
  'c2dfeb8e297ecb29e6b83df501f9710d7361e28cca7e7c3da98b293abf071ed8';

const meshOf = (name: string): Mesh => {
  const found = parts.filter((part) => part.name === name);
  expect(found.map((part) => part.name)).toEqual([name]);
  return found[0].mesh;
};
const middle = (of: Mesh): Vec3 => {
  const { lo, hi } = bounds(of);
  return [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2];
};
const distance = (a: Vec3, b: Vec3): number => Math.hypot(...sub(a, b));
const normal = ([a, b, c]: Mesh[number]): Vec3 =>
  unit(cross(sub(b, a), sub(c, a)));
/** Area of the faces turned within the given angle of straight ahead. */
const ahead = (of: Mesh, degrees: number): number =>
  areaOf(of.filter((t) => normal(t)[1] > Math.cos((degrees * Math.PI) / 180)));

describe('Hunchback body', () => {
  // A cached registry can hide an initialization cycle in the builder.
  it.each([
    [
      'finishes',
      "require('./scripts/miniatures/bodies/hunchback/finishes').hunchbackBody",
    ],
    [
      'registry',
      "require('./scripts/miniatures/bodies/sculptedBodies').SCULPTED.hunchback",
    ],
  ])('reads the board parts through %s in a fresh process', (_, entry) => {
    const output = execFileSync(
      process.execPath,
      [
        '--import',
        'tsx',
        '-e',
        `console.log(JSON.stringify(${entry}.boardParts))`,
      ],
      { cwd: join(__dirname, '../../..'), encoding: 'utf8' },
    );
    expect(JSON.parse(output)).toEqual(hunchbackBody.boardParts);
  });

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

  it('carries the housing on its right and scope, slots and drum on its left', () => {
    for (const { name, mesh: of } of parts) {
      const side = /^r[tal]-/.test(name) ? 1 : /^l[tal]-/.test(name) ? -1 : 0;
      if (side) expect([name, middle(of)[0] * side > 0]).toEqual([name, true]);
    }
    // Each one-sided part exists once, on this side, and has no twin.
    for (const [name, twin, side] of [
      ['rt-mouth', 'lt-mouth', 1],
      ['rt-face', 'lt-face', 1],
      ['rt-jacket-mid', 'lt-jacket-mid', 1],
      ['rt-chin', 'lt-chin', 1],
      ['lt-drum-2', 'rt-drum-2', -1],
      ['lt-drum-cap', 'rt-drum-cap', -1],
      ['lt-slot', 'rt-slot', -1],
      ['hd-ear-plate', '', -1],
      ['hd-scope', '', -1],
    ] as const) {
      expect([name, middle(meshOf(name))[0] * side > 5]).toEqual([name, true]);
      expect(parts.filter((part) => part.name === twin)).toEqual([]);
    }
    const housing = middle(meshOf('rt-jacket-mid'));
    expect(housing[0]).toBeGreaterThan(14);
    expect(housing[2]).toBeGreaterThan(88);
    expect(middle(meshOf('hd-scope'))[0]).toBeLessThan(-5);
    expect(middle(meshOf('hd-ear-plate'))[0]).toBeLessThan(-10);
    expect(middle(meshOf('lt-drum-2'))[1]).toBeLessThan(-10);
    expect(middle(meshOf('lt-slot'))[0]).toBeLessThan(-15);
  });

  it('closes the housing with a flat plate for the main weapon', () => {
    const face = bounds(meshOf('rt-face'));
    const rim = bounds(meshOf('rt-mouth'));
    expect(ahead(meshOf('rt-face'), 1)).toBeGreaterThan(110);
    expect(face.hi[1]).toBeLessThan(rim.hi[1]);
    expect((face.lo[0] + face.hi[0]) / 2).toBeCloseTo(
      (rim.lo[0] + rim.hi[0]) / 2,
      6,
    );
    // Nothing but the four corner bolts stands in front of the plate.
    const inFront = parts.filter(({ name, mesh: of }) => {
      const b = bounds(of);
      return (
        name !== 'rt-mouth' &&
        b.hi[1] > face.hi[1] + 0.01 &&
        [0, 2].every((k) => b.lo[k] < face.hi[k] && b.hi[k] > face.lo[k])
      );
    });
    expect(inFront.map(({ name }) => name)).toEqual([
      'rt-bolt-0',
      'rt-bolt-1',
      'rt-bolt-2',
      'rt-bolt-3',
    ]);
  });

  it('gives both belly plates and both forearm trays a face for weapons', () => {
    for (const name of ['rt-belly', 'lt-belly'])
      expect(ahead(meshOf(name), 30)).toBeGreaterThan(40);
    for (const name of ['ra-tray-end', 'la-tray-end'])
      expect(ahead(meshOf(name), 30)).toBeGreaterThan(30);
  });

  it('keeps every window slat in front of the glass and inside the frame', () => {
    const glass = parts.filter(({ name }) => name.includes('glass'));
    expect(glass.map(({ name }) => name).sort()).toEqual([
      'hd-glass-front',
      'hd-glass-left',
      'hd-glass-right',
    ]);
    for (const { name, mesh: pane } of glass) {
      const side = name.slice('hd-glass-'.length);
      // The pane's plane, from its largest triangle.
      const face = [...pane].sort((a, b) => areaOf([b]) - areaOf([a]));
      const out: Vec3 =
        side === 'front' ? [0, 1, 0] : [side === 'right' ? 1 : -1, 0.4, 0];
      const front = face.find((t) => {
        const n = normal(t);
        return n[0] * out[0] + n[1] * out[1] > 0.5;
      })!;
      const n = normal(front);
      const over = ([x, y, z]: Vec3): number =>
        (x - front[0][0]) * n[0] +
        (y - front[0][1]) * n[1] +
        (z - front[0][2]) * n[2];
      const slats = parts.filter((p) => p.name.startsWith(`hd-slat-${side}-`));
      expect(slats).toHaveLength(side === 'front' ? 5 : 4);
      const reach = Math.max(
        ...meshOf('hd-window-' + side)
          .flat()
          .map(over),
      );
      for (const slat of slats) {
        const depths = slat.mesh.flat().map(over);
        expect(Math.min(...depths)).toBeGreaterThan(0.1);
        expect(Math.max(...depths)).toBeLessThan(reach);
      }
    }
  });

  it('stands 100 tall on both soles with thighs and shins of equal length', () => {
    const { lo, hi } = bounds(mesh);
    expect(lo[2]).toBeCloseTo(0, 6);
    expect(hi[2]).toBeCloseTo(100, 6);
    for (const [prefix, side] of [
      ['rl-', 1],
      ['ll-', -1],
    ] as const) {
      const flat = meshOf(prefix + 'sole').filter((t) =>
        t.every((p) => Math.abs(p[2]) < 1e-6),
      );
      expect(areaOf(flat)).toBeGreaterThan(300);
      const { hip, knee, ankle } = stance(side);
      expect(distance(hip, knee)).toBeCloseTo(23.4, 6);
      expect(distance(knee, ankle)).toBeCloseTo(23.4, 6);
    }
  });

  it('leads with the right foot and turns the hips at most ten degrees', () => {
    const lead = middle(meshOf('rl-sole'))[1] - middle(meshOf('ll-sole'))[1];
    expect(lead).toBeGreaterThan(35);
    expect(lead).toBeLessThan(38);
    // The turn, measured between the two round hip rings of the pelvis.
    const right = middle(meshOf('ct-hip-ring-0'));
    const left = middle(meshOf('ct-hip-ring-1'));
    const turn =
      (Math.atan2(right[1] - left[1], right[0] - left[0]) * 180) / Math.PI;
    expect(Math.abs(turn)).toBeGreaterThan(3);
    expect(Math.abs(turn)).toBeLessThanOrEqual(10);
  });

  it('has closed shells joined into a single body after STL rounding', () => {
    expect(brokenParts(parts)).toEqual([]);
    expect(repeatedParts(parts)).toEqual([]);
    const written = readTriangles(encodeStl(mesh).bytes);
    expect(check(written).open).toBe(0);
    expect(attachedGroups(written)).toHaveLength(1);
  });

  it('simplifies each solid separately even when several share a name', () => {
    const { positions, indices } = readStl(encodeStl(mesh).bytes);
    const shells = enumerateShells(positions, indices);
    expect(shells).toHaveLength(439);
    const budgets = hunchbackBody.boardParts;
    expect(budgets).toHaveLength(shells.length);
    // Board simplification consumes slices of consecutive triangles.
    let start = 0;
    for (const [i, { triangles }] of shells.entries()) {
      expect(triangles[0]).toBe(start);
      expect(triangles.at(-1)).toBe(start + triangles.length - 1);
      expect(budgets?.[i]).toBe(triangles.length);
      start += triangles.length;
    }
  });

  it('lists every part for the paint in the order it is built', () => {
    expect(list.sha256).toBe(pinned);
    expect(list.parts).toEqual(
      parts.map((part) => [
        part.name,
        readStl(encodeStl(part.mesh).bytes).indices.length / 3,
      ]),
    );
  });

  it('writes the pinned geometry from the registered builder without a print', () => {
    const dir = mkdtempSync(join(tmpdir(), 'body-'));
    try {
      const file = join(dir, 'Hunchback.stl');
      expect(JSON.parse(buildBody('hunchback', file)).sha256).toBe(pinned);
      const bytes = readFileSync(file);
      expect(readStl(bytes).indices.length / 3).toBe(58070);
      expect(bytes.equals(encodeStl(mesh).bytes)).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
