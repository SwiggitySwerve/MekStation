/**
 * Welding a body, finding its shells and counting its open seams give the
 * same answer in the same order as the plain versions of those rules.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import {
  awkwardSurfaces,
  bits,
} from '@/components/gameplay/miniatureHierarchy/__tests__/awkwardSurfaces';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import { pointKey } from '@/components/gameplay/miniatureHierarchy/bodySegmentationClip';
import {
  SectionCutMode,
  type ISectionCut,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';

import { stripMesh } from '../gallery/stripMesh';
import { countOpenSeams } from '../gallery/verifySeams';
import { enumerateShells } from '../mounts/source';

/** Each point is known by its text, and each vertex by the first of its kind. */
function weldByText(group: G) {
  const points: number[] = [],
    indices: number[] = [],
    materials: M[] = [],
    protectedFaces: number[] = [];
  const ids = new Map<string, number>();
  for (const s of awkwardSurfaces().filter((own) => own.group === group))
    for (let i = 0; i < s.indices.length; i++) {
      if (i === 0)
        for (let v = 0; v < s.positions.length; v += 3) {
          const point = [...s.positions.subarray(v, v + 3)];
          const key = pointKey(point[0], point[1], point[2]);
          if (ids.has(key)) continue;
          ids.set(key, ids.size);
          points.push(...point);
        }
      if (i % 3 === 0) {
        materials.push(s.material);
        if ([M.Eye, M.Glint, M.Helmet].includes(s.material))
          protectedFaces.push(indices.length / 3);
      }
      const at = 3 * s.indices[i];
      const [x, y, z] = s.positions.subarray(at, at + 3);
      indices.push(ids.get(pointKey(x, y, z))!);
    }
  return {
    positions: Float32Array.from(points),
    indices: Uint32Array.from(indices),
    materials,
    protectedFaces,
  };
}

/** Grow each shell from its first triangle until nothing more shares a
 * vertex with it. */
function shellsByGrowth(positions: Float32Array, indices: Uint32Array) {
  const count = indices.length / 3;
  const corners = (t: number) => [...indices.subarray(3 * t, 3 * t + 3)];
  const taken = new Set<number>();
  const shells = [];
  for (let first = 0; first < count; first++) {
    if (taken.has(first)) continue;
    const vertices = new Set(corners(first));
    const own = new Set([first]);
    for (let size = 0; size !== own.size; ) {
      size = own.size;
      for (let t = first; t < count; t++)
        if (!own.has(t) && corners(t).some((v) => vertices.has(v))) {
          own.add(t);
          corners(t).forEach((v) => vertices.add(v));
        }
    }
    own.forEach((t) => taken.add(t));
    const ends = (pick: (...values: number[]) => number) =>
      [0, 1, 2].map((axis) =>
        pick(...[...vertices].map((v) => positions[3 * v + axis])),
      );
    shells.push({
      id: shells.length,
      triangles: [...own].sort((a, b) => a - b),
      lo: ends(Math.min),
      hi: ends(Math.max),
    });
  }
  return shells;
}

it.each([G.Upper, G.Lower])('welds the %s body as its text says', (group) => {
  const expected = weldByText(group);
  const mesh = stripMesh(awkwardSurfaces(), group);
  expect(bits(mesh.positions)).toBe(bits(expected.positions));
  expect(bits(mesh.indices)).toBe(bits(expected.indices));
  expect(mesh.materialByTriangle).toEqual(expected.materials);
  expect([...mesh.protectedFaces]).toEqual(expected.protectedFaces);
  const shells = shellsByGrowth(expected.positions, expected.indices);
  expect(shells.length).toBeGreaterThan(20);
  expect(mesh.shells).toEqual(shells);
  expect(enumerateShells(expected.positions, expected.indices)).toEqual(shells);
});

describe('open seams', () => {
  const section = SectionId.LEFT_FOREARM;
  const cut = (own: Partial<ISectionCut>): ISectionCut => ({
    section,
    group: G.Upper,
    mode: SectionCutMode.CLIP_AND_CAP,
    plane: { point: [0.5, 0, 0], normal: [1, 0, 0] },
    ...own,
  });
  const bounds = { lo: [-2, -2, -2], hi: [2, 2, 2] } as const;
  const plane = { point: [0.1, -0.2, 0.3], normal: [0.6, 0, 0.8] } as const;

  it.each<[string, ISectionCut, number, number]>([
    ['across', cut({}), 20, 62],
    ['along a slope', cut({ plane }), 23, 37],
    ['with the walls of a box', cut({ bounds, clipBounds: true }), 0, 123],
  ])('are counted %s', (_, own, capped, opened) => {
    const body = awkwardSurfaces();
    const { surfaces } = segmentBodySurfaces(body, [section], [own]);
    // Take every second triangle away to open the rims.
    const holed = surfaces.map((s) => ({
      ...s,
      indices: s.indices.filter((_index, i) => i % 6 < 3),
    }));
    expect([
      countOpenSeams(body, surfaces, [own]),
      countOpenSeams(body, holed, [own]),
    ]).toEqual([capped, opened]);
  });
});
