/**
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';

import { segmentBodySurfaces } from '../bodySegmentation';
import { dropScraps } from '../cutScraps';
import { type ISectionCut, SectionCutMode } from '../hardpoints';
import { SectionId } from '../sectionHierarchy';

/** A closed box. `shift` moves the back wall, as a last-digit mismatch does. */
function box(
  lo: readonly number[],
  hi: readonly number[],
  { group = G.Upper, shift = 0 } = {},
): IMiniatureSurface[] {
  const [x0, y0, z0] = lo;
  const [x1, y1, z1] = hi;
  const positions = new Float32Array(
    [z0, z1].flatMap((z) => [x0, y0, z, x1, y0, z, x1, y1, z, x0, y1, z]),
  );
  const surface = (indices: number[], move = 0): IMiniatureSurface => ({
    group,
    material: M.Armor,
    positions: positions.map((v, i) => (i % 3 === 1 ? v + move : v)),
    normals: new Float32Array(24).fill(1),
    indices: new Uint32Array(indices),
  });
  return [
    surface([0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7]),
    surface([0, 1, 5, 0, 5, 4, 1, 2, 6, 1, 6, 5, 3, 0, 4, 3, 4, 7]),
    surface([2, 3, 7, 2, 7, 6], shift),
  ];
}
// Removes everything to the right of x = 1.
const cut: ISectionCut = {
  section: SectionId.RIGHT_TORSO,
  mode: SectionCutMode.CLIP_AND_CAP,
  group: G.Upper,
  plane: { point: [1, 0, 0], normal: [2, 0, 0] },
};
/** The mesh without its faces in the plane, as a cut that finds no cap leaves it. */
const open = (mesh: readonly IMiniatureSurface[]): IMiniatureSurface[] =>
  mesh.map((s) => ({
    ...s,
    indices: s.indices.filter((_, i) => {
      const corners = s.indices.subarray(i - (i % 3), i - (i % 3) + 3);
      return corners.some((v) => s.positions[3 * v] !== 1);
    }),
  }));
const triangles = (mesh: readonly IMiniatureSurface[]) =>
  mesh.reduce((n, s) => n + s.indices.length / 3, 0);

it('drops a shell that is thin behind its cut face and keeps a thick one', () => {
  // Faces of 4 x 4, so a scrap is thinner than 0.35 x 4.
  const [thin, thick] = [1.3, 1.5].map((d) => box([1 - d, 0, 0], [1, 4, 4]));
  expect(dropScraps(thin, cut, open(thin))).toEqual([]);
  expect(dropScraps(thick, cut, open(thick))).toEqual(thick);
});

it('keeps a thin shell that the cut closed without the repair', () => {
  const scrap = box([0.5, 0, 0], [1, 4, 4]);
  const other = box([0.5, 10, 0], [1, 14, 4]);
  const mesh = [...scrap, ...other];
  expect(dropScraps(mesh, cut, mesh)).toEqual(mesh);
  expect(dropScraps(mesh, cut, [...scrap, ...open(other)])).toEqual(scrap);
});

it.each([
  [3.5, 0],
  [3.7, 12],
])('asks for nearly the whole face (%s of 4 closed)', (width, left) => {
  // Without the repair the cap reaches only so far up the face.
  const scrap = box([0.5, 0, 0], [1, 4, 4]);
  const cap: IMiniatureSurface = {
    group: G.Upper,
    material: M.Frame,
    positions: new Float32Array([1, 0, 0, 1, 4, 0, 1, 4, width, 1, 0, width]),
    normals: new Float32Array(12).fill(1),
    indices: new Uint32Array([0, 1, 2, 0, 2, 3]),
  };
  expect(triangles(dropScraps(scrap, cut, [...open(scrap), cap]))).toBe(left);
});

it('keeps a hull that another cut left open', () => {
  // Without its roof, and without its left side, behind a tilted cut as well.
  const hull = box([-4, 0, 0], [1, 4, 9]);
  const without = (mesh: readonly IMiniatureSurface[], k: number, at: number) =>
    mesh.map((s) => ({
      ...s,
      indices: s.indices.filter((_, i) => {
        const corners = s.indices.subarray(i - (i % 3), i - (i % 3) + 3);
        return corners.some((v) => s.positions[3 * v + k] !== at);
      }),
    }));
  const roofless = without(hull, 2, 9);
  for (const mesh of [roofless, without(roofless, 0, -4)])
    for (const z of [0, 9, 40]) {
      const plane = { ...cut.plane, point: [1, 0, z] as const };
      expect(dropScraps(mesh, { ...cut, plane }, open(mesh))).toEqual(mesh);
    }
});

it('leaves a thin shell alone when it does not end at the plane', () => {
  const plate = box([0, 0, 0], [0.5, 4, 4]);
  expect(dropScraps(plate, cut, open(plate))).toEqual(plate);
});

it('leaves the other half of the body alone', () => {
  const legs = box([0.5, 0, 0], [1, 4, 4], { group: G.Lower });
  expect(dropScraps(legs, cut, open(legs))).toEqual(legs);
});

it('takes a scrap out of a surface that it shares, with its unused points', () => {
  const hull = box([-4, 0, 0], [1, 4, 4]);
  const scrap = box([0.5, 10, 0], [1, 14, 4]);
  const joined = hull.map((s, n) => ({
    ...s,
    positions: Float32Array.from([...s.positions, ...scrap[n].positions]),
    normals: Float32Array.from([...s.normals, ...scrap[n].normals]),
    indices: Uint32Array.from([
      ...s.indices,
      ...Array.from(scrap[n].indices, (i) => i + 8),
    ]),
  }));
  const left = dropScraps(joined, cut, open(joined));
  expect(triangles(left)).toBe(12);
  for (const s of left) {
    expect(Math.max(...s.positions)).toBe(4);
    expect(new Set(s.indices).size).toBe(s.positions.length / 3);
    expect(s.normals).toHaveLength(s.positions.length);
  }
});

it('keeps a scrap that is welded to a thick shell', () => {
  // They share the corner line at y = 4.
  const mesh = [...box([-4, 0, 0], [1, 4, 4]), ...box([1, 4, 0], [0.5, 8, 4])];
  expect(triangles(dropScraps(mesh, cut, open(mesh)))).toBe(24);
});

describe('a lost section', () => {
  const hull = box([-4, 0, 0], [3, 4, 4], { shift: 2 ** -21 });
  const arm = box([0.5, 10, 0], [3, 14, 4]);
  const torn = box([0.5, 10, 0], [3, 14, 4], { shift: 2 ** -20 });
  const lose = (mesh: readonly IMiniatureSurface[], repair: boolean) =>
    segmentBodySurfaces(mesh, [cut.section], [cut], { repair }).surfaces;
  const reach = (mesh: readonly IMiniatureSurface[]) =>
    Math.max(
      ...mesh.flatMap((s) =>
        Array.from(s.indices, (i) => s.positions[3 * i + 1]),
      ),
    );

  it('takes its thin scraps along when their outline needed a repair', () => {
    expect(reach(lose([...hull, ...torn], true))).toBeLessThan(5);
    expect(reach(lose([...hull, ...arm], true))).toBe(14);
  });

  it('keeps them without the repair, and where the plain cut closes', () => {
    expect(reach(lose([...hull, ...torn], false))).toBeCloseTo(14, 4);
    const whole = [...box([-4, 0, 0], [3, 4, 4]), ...arm];
    expect(lose(whole, true)).toEqual(lose(whole, false));
    expect(reach(lose(whole, true))).toBe(14);
  });
});
