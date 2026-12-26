/**
 * The Javelin build on a synthetic print with a wide stance and a tilted stride.
 * @spec docs/miniature-weapon-mounts.md
 */
import { attachedGroups } from '../bodies/attach';
import { BODIES, brokenParts, repeatedParts } from '../bodies/build';
import { SIDE_CUT_SHARE } from '../bodies/galleryCuts';
import { javelin, JAVELIN_PRINT } from '../bodies/javelin';
import { bounds, check } from '../bodies/measure';
import { type Mesh } from '../bodies/mesh';
import { box, eachSide } from '../bodies/shapes';
import { asDownload, written } from './bodyShapes.test-support';

function print(stride = 4, helmet = true): Mesh {
  const meshes = [box(-11, 11, -9, 9, 47, 59), box(-15, 15, -12, 21, 60, 83)];
  if (helmet) meshes.push(box(-9, 9, -10, 10, 85, 100));
  eachSide((s) => {
    const y = stride * s;
    const limb = (
      x: number,
      half: number,
      depth: number,
      bottom: number,
      top: number,
      at = y,
    ) =>
      meshes.push(
        box(s * x - half, s * x + half, at - depth, at + depth, bottom, top),
      );
    limb(11, 4, 4, 48, 56, 0);
    limb(15, 6, 6, 27, 55);
    limb(17, 5, 4, 25, 32);
    limb(18, 5, 5, 10, 30);
    limb(19, 5, 4, 7, 14);
    limb(19, 6, 9, 0, 8);
    limb(21, 5, 3, 0.3, 3.8, y + 10);
    limb(16, 3, 4, 35, 42, y - 6);
    limb(18, 3, 4, 14, 21, y - 6);
  });
  return asDownload(meshes.flat(), '-y');
}

const parts = javelin(print());
const body = written(parts.flatMap((p) => p.mesh));
const shape = (name: string, list = parts) =>
  bounds(list.find((p) => p.name === name)!.mesh);

describe('Javelin body', () => {
  it('pins the posed V2 and refuses a missing dome', () => {
    expect(BODIES.javelin.inputs).toEqual([JAVELIN_PRINT]);
    expect(() => javelin(print(4, false))).toThrow(/dome/);
  });
  it('stands on the soles as one closed, outward-facing assembly after writing', () => {
    expect(brokenParts(parts)).toEqual([]);
    expect(repeatedParts(parts)).toEqual([]);
    expect(check(body).open).toBe(0);
    expect(attachedGroups(body)).toHaveLength(1);
    expect(bounds(body).lo[2]).toBe(0);
    expect(bounds(body).hi[2]).toBe(100);
  });
  it('discards the fused rack shell and keeps two clear flat launcher seats outside the center cut', () => {
    const cut = bounds(body).size[0] * SIDE_CUT_SHARE;
    expect(shape('spine').hi[0]).toBeLessThan(cut);
    eachSide((s, tag) => {
      const plate = shape('launcher-seat' + tag);
      expect(
        Math.min(...[plate.lo[0], plate.hi[0]].map((x) => s * x)),
      ).toBeGreaterThan(cut);
      expect(plate.size[0]).toBeGreaterThan(10);
      expect(plate.size[2]).toBeGreaterThan(18);
      const face = parts
        .flatMap((p) => p.mesh)
        .flat()
        .filter(([x, , z]) => s * x > cut && s * x < 23 && z > 65 && z < 83);
      expect(Math.max(...face.map((p) => p[1]))).toBeCloseTo(plate.hi[1]);
    });
    // The source chest projects beyond the new faces.
    expect(parts.some((p) => p.name.startsWith('WEAPON-'))).toBe(false);
    expect(shape('glass').lo[2]).toBeLessThan(91);
    expect(shape('glass').hi[2]).toBeGreaterThan(93.4);
    expect(shape('chin').hi[2]).toBeLessThan(91);
    expect(shape('visor-hood').lo[2]).toBeGreaterThan(93.4);
  });
  it('follows each printed knee, shin and boot independently', () => {
    const moved = javelin(print(6));
    eachSide((s, tag) => {
      for (const name of ['knee-guard', 'greave', 'sole']) {
        const key = name + tag;
        expect(shape(key, moved).hi[1] - shape(key).hi[1]).toBeCloseTo(
          2 * s,
          4,
        );
      }
    });
    expect(shape('launcher-seat-right', moved)).toEqual(
      shape('launcher-seat-right'),
    );
  });
});
