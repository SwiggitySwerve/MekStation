/**
 * The shared sculpting kit for bodies modelled from code alone.
 */
import { octagon } from '../bodies/cyclops/parts';
import { bounds, check, isSolid } from '../bodies/measure';
import { mul, partList, sub, unit, type Mesh, type Vec3 } from '../bodies/mesh';
import {
  alongLine,
  bevelled,
  planeAt,
  planesOf,
  plated,
} from '../bodies/plates';
import {
  fist,
  limb,
  loft,
  neg,
  round,
  tunnel,
  X,
  Y,
  Z,
} from '../bodies/sculpt';
import { cutRect, facePart, slab } from '../bodies/shapes';
import * as solids from '../bodies/solids';
import { sweep } from '../bodies/spider/forms';
import * as stinger from '../bodies/stinger/parts';
import { cube, gridBox } from './bodyShapes.test-support';
import { doubledFaces } from './bodySurface.test-support';

const rounded = (p: Vec3): number[] => p.map((v) => +v.toFixed(3) + 0);
const size = (mesh: Mesh): number[] => rounded(bounds(mesh).size);

/** Where a placement puts one point. */
const moved = (place: (mesh: Mesh) => Mesh, p: Vec3): number[] =>
  rounded(place([[p, p, p]])[0][0]);

/** @spec docs/miniature-weapon-mounts.md */
it('detects a thin strip of overlapping faces beside a cover', () => {
  const underCover = (end: number) =>
    doubledFaces([
      { name: 'base', mesh: gridBox([0, 0, 0], [10, 10, 1], () => 1) },
      { name: 'inset', mesh: gridBox([1, 1, 0.2], [9, 9, 1], () => 1) },
      { name: 'cover', mesh: gridBox([0.8, 0.8, 0.5], [end, 9.1, 2], () => 1) },
    ]);
  expect(underCover(9.1)).toEqual([]);
  expect(underCover(8.9).map((pair) => pair.shells)).toEqual(['base / inset']);
});

describe('alongLine', () => {
  it('points local X outboard on either side without inverting a scaled limb', () => {
    for (const side of [-1, 1] as const)
      for (const z of [-5, 5]) {
        const place = limb([4, 0, 0], [4, 0, z], side, [0, 1, 0], 1.5);
        expect(moved(place, [2, 1, 0])).toEqual([4 + 3 * side, 1.5, 0]);
        expect(moved(place, [0, 0, 2])).toEqual([4, 0, 3 * Math.sign(z)]);
        expect(isSolid(place(cube()))).toBe(true);
      }
  });

  it('runs +Z along the line and turns +Y to the front', () => {
    const place = alongLine([5, 0, 0], [9, 0, 0], [0, 0, 1]);
    expect(moved(place, [0, 0, 3])).toEqual([8, 0, 0]);
    expect(moved(place, [0, 2, 0])).toEqual([5, 0, 2]);
    // The three axes keep their hand, so no part turns inside out.
    expect(moved(place, [1, 0, 0])).toEqual([5, 1, 0]);
    expect(isSolid(place(cube()))).toBe(true);
  });

  it('keeps a fixed turn on a line along the front', () => {
    for (const y of [4, -4])
      for (const off of [0, 1e-9, -1e-9, 0.01, -0.01]) {
        const place = alongLine([0, 0, 0], [off, y, off]);
        const top = moved(place, [0, 2, 0]);
        expect(top[2]).toBeCloseTo(2, 1);
        expect(moved(place, [0, 0, 1])[1]).toBeCloseTo(Math.sign(y), 1);
      }
  });
});

describe('facePart', () => {
  it('gives up an `up` that runs along the direction, and only that', () => {
    const top = (direction: Vec3, up?: Vec3): number[] =>
      moved((mesh) => facePart([0, 0, 0], direction, mesh, up), [0, 0, 1]);
    expect(top([0, 0, 5], [0, 0, 2])).toEqual([0, 1, 0]);
    expect(top([0, 3, 0], [0, -1, 0])).toEqual([0, 0, 1]);
    // Five degrees off is still a direction to lean to.
    const lean = 0.0872;
    expect(top([-lean, 0, 1], [0, 0, 1])[0]).toBeCloseTo(1, 1);
  });
});

describe('fist', () => {
  const made = (wrist: Vec3, elbow: Vec3, up?: Vec3): Map<string, Mesh> => {
    const { part, parts } = partList();
    fist(part, 'hand-', wrist, elbow, 1, 1, up);
    return new Map(parts.map(({ name, mesh }) => [name, mesh]));
  };
  const middle = (mesh: Mesh): Vec3 => {
    const { lo, hi } = bounds(mesh);
    return [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2];
  };
  /** The way from the palm to the root of the thumb. */
  const thumb = (hand: Map<string, Mesh>): Vec3 =>
    unit(
      sub(middle(hand.get('hand-thumb-a')!), middle(hand.get('hand-palm')!)),
    );

  it('is solid and thumb forward on a vertical forearm, whatever the offset', () => {
    for (const z of [62, 38])
      for (const off of [0, 0.01, -0.01]) {
        const hand = made([10, 0, 50], [10 + off, off, z]);
        expect(hand.size).toBe(17);
        for (const mesh of hand.values()) expect(check(mesh).open).toBe(0);
        expect(check([...hand.values()].flat()).volume).toBeGreaterThan(100);
        expect(thumb(hand)[1]).toBeGreaterThan(0.7);
      }
  });

  it('turns its thumb up on a level forearm, or toward the given `up`', () => {
    expect(thumb(made([10, 12, 50], [10, 0, 50]))[2]).toBeGreaterThan(0.7);
    const hanging = thumb(made([10, 0, 50], [10, 0, 62], [1, 0, 0]));
    expect(hanging[0]).toBeGreaterThan(0.7);
  });
});

describe('one owner for each form', () => {
  it('skins loops and cuts corners with the shared functions', () => {
    expect(sweep).toBe(solids.loft);
    expect(stinger.loft).toBe(solids.loft);
    expect(octagon).toBe(cutRect);
  });

  it('cuts at most 2/5 of a side from a shell and 1/3 from a slab', () => {
    const across = (points: readonly Vec3[]): number =>
      Math.min(...points.filter((p) => p[1] === 0).map((p) => p[0]));
    const shell = loft([[0, 0, 3, 0, 9, 8]]);
    expect(shell).toHaveLength(8);
    expect(across(shell)).toBeCloseTo(1.2);
    expect(tunnel([[7, 0, 3, 0, 9, 8]])).toEqual(
      shell.map(([x, z]) => [x, 7, z]),
    );
    const plate = slab(
      [
        [0, 0, 3, 0, 9],
        [1, 0, 3, 0, 9],
      ],
      8,
    );
    expect(across(plate.flat())).toBeCloseTo(1);
    expect(isSolid(plate)).toBe(true);
  });

  it('rounds a form to the radii it is given', () => {
    const form = solids.hull(round([1, 2, 3], [2, 3, 4]).dome(-90, 24, 10));
    expect(isSolid(form)).toBe(true);
    expect(rounded(bounds(form).hi)[2]).toBe(7);
    expect(size(form)[0]).toBeCloseTo(4, 1);
  });
});

describe('bevelled', () => {
  const box = (x: number, y: number, z: number) =>
    planesOf(
      cube().flatMap((t) => t.map((p): Vec3 => [p[0] * x, p[1] * y, p[2] * z])),
    );

  it('bevels a solid and narrows a thin plate', () => {
    const solid = bevelled(box(2, 2, 2), 0.5);
    expect(isSolid(solid)).toBe(true);
    expect(size(solid)).toEqual([4, 4, 4]);
    const thin = bevelled(box(2, 0.15, 2), 0.5);
    expect(isSolid(thin)).toBe(true);
    // The two bevels of an edge meet inside the 4 by 4 outline.
    expect(size(thin)).toEqual([3.593, 0.3, 3.593]);
  });

  it('refuses planes that leave the solid open', () => {
    const open = [X(2), neg(X(-2)), Y(2), neg(Y(-2)), Z(2)];
    expect(() => bevelled(open, 0.5)).toThrow('so the solid is open');
    expect(() => bevelled([planeAt([0, 0, 0], [1, 1, 1])], 0.5)).toThrow(
      'no plane ends the face at 0.00 along 0.58, 0.58, 0.58',
    );
    expect(isSolid(bevelled([...open, neg(Z(-2))], 0.5))).toBe(true);
  });

  it('names a plate that its bevel uses up', () => {
    expect(() => bevelled(box(0.5, 0.5, 0.5), 2)).toThrow(
      'a bevel 2 wide leaves nothing of the plate at -0.50..0.50, -0.50..0.50, -0.50..0.50',
    );
  });

  it('makes nothing of planes that enclose nothing', () => {
    expect(bevelled([...box(1, 1, 1), neg(X(3))], 0.2)).toEqual([]);
    // A seam beside the solid leaves one plate and no empty one.
    const corners = cube()
      .flat()
      .map((p) => mul(p, 3));
    const whole = plated(corners, { cuts: [X(9)] });
    expect(check(whole).open).toBe(0);
    expect(size(whole)).toEqual([6, 6, 6]);
  });
});
