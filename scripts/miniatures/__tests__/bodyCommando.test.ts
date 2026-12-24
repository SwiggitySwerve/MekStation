/** @spec docs/miniature-weapon-mounts.md */
import { attachedGroups } from '../bodies/attach';
import { BODIES, brokenParts, repeatedParts } from '../bodies/build';
import { areaOf, bounds, check } from '../bodies/measure';
import { stored } from '../bodies/mesh';
import { encodeStl, readTriangles } from '../bodies/stlFile';

const parts = BODIES.commando.make(new Map());
const mesh = parts.flatMap((p) => p.mesh);
const part = (name: string) => parts.find((p) => p.name === name)!.mesh;
const box = (name: string) => bounds(part(name));
const scope = parts.filter(({ name }) => name.includes('goggle'));

describe('Commando body', () => {
  it('keeps the forehead camera on the right and the scope under the left brow', () => {
    const camera = box('hd-glass-camera');
    expect(camera.lo[0]).toBeGreaterThan(0);
    expect(camera.lo[2]).toBeGreaterThan(90);
    const lens = box('hd-glass-goggle');
    const eye = box('hd-glass-eye1');
    expect(lens.hi[0]).toBeLessThan(eye.lo[0]);
    expect(lens.lo[2]).toBeLessThan(eye.hi[2]);
    expect(lens.hi[2]).toBeGreaterThan(eye.lo[2]);
    expect(lens.hi[1]).toBeGreaterThan(eye.hi[1]);
    expect(lens.hi[1]).toBeLessThanOrEqual(box('hd-mask').hi[1]);
    expect(box('hd-frame-goggle').lo[1]).toBeLessThan(eye.lo[1]);
  });

  it('separates every scope triangle from the visor, including its bars and sills', () => {
    const windows = parts.filter(({ name }) =>
      /^hd-(glass-eye|window-bar|sill)/.test(name),
    );
    expect(windows).toHaveLength(13);
    expect(scope.map((p) => p.name)).toEqual(
      expect.arrayContaining([
        'hd-frame-goggle',
        'hd-glass-goggle',
        'hd-goggle-housing',
        'hd-goggle-ring',
      ]),
    );
    // A separating plane outside the left jamb excludes even tangential contact.
    const edge = stored(bounds(windows.flatMap((p) => p.mesh)).lo[0]);
    const intrusions = scope.flatMap(({ name, mesh: faces }) =>
      faces.flatMap((t, i) =>
        t.some(([x]) => stored(x) >= edge) ? [name + '#' + i] : [],
      ),
    );
    expect(intrusions).toEqual([]);
  });

  it('rests on the full flat of each heel and both toes', () => {
    for (const side of ['rl-', 'll-']) {
      for (const end of ['heel', 'toe1', 'toe-1']) {
        const ground = part(side + end).filter((t) =>
          t.every((p) => Math.abs(p[2]) < 1e-6),
        );
        expect(areaOf(ground)).toBeCloseTo(end === 'heel' ? 201.72 : 58.07, 1);
      }
    }
  });

  it('keeps the unarmed silhouette and stride', () => {
    const { lo, size } = bounds(mesh);
    expect(lo[2]).toBeCloseTo(0, 6);
    expect(size[2]).toBeCloseTo(100, 6);
    expect(size[0]).toBeCloseTo(66.75, 1);
    expect(size[1]).toBeCloseTo(62.68, 1);
    expect(box('hd-shell').size[0]).toBeCloseTo(15.86, 1);
    const ankle = (name: string) => box(name).lo[1] + box(name).size[1] / 2;
    expect(ankle('rl-ankle') - ankle('ll-ankle')).toBeCloseTo(31.17, 1);
    expect(parts.some((p) => p.name.startsWith('WEAPON-'))).toBe(false);
  });

  it('has closed outward shells joined into one body after STL rounding', () => {
    expect(brokenParts(parts)).toEqual([]);
    expect(repeatedParts(parts)).toEqual([]);
    const written = readTriangles(encodeStl(mesh).bytes);
    expect(check(written).open).toBe(0);
    expect(attachedGroups(written)).toHaveLength(1);
  });
});
