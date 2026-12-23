/**
 * Welding a body, finding its shells and counting its open seams give the
 * same answer in the same order as the plain versions of those rules.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Vector3 } from 'three';

import {
  awkwardSurfaces,
  bits,
  type Block,
  numbers,
  surface,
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

import { section, type Face } from '../gallery/barrelSections';
import { sliceHardware } from '../gallery/stripCandidates';
import { StripEdits, stripMesh } from '../gallery/stripMesh';
import { shellTree } from '../gallery/stripShellGeometry';
import { attached } from '../gallery/verifyFragments';
import { countOpenSeams } from '../gallery/verifySeams';
import { crosses, meshTree } from '../mounts/checks';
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

// Two triangles that hang together through one corner only. Every pair of
// places counts, because the sides are joined one after the other.
it.each(
  [0, 1, 2].flatMap((first) => [0, 1, 2].map((second) => [first, second])),
)(
  'keeps triangles together that share corner %d of one and %d of the other',
  (first, second) => {
    const indices = Uint32Array.from([0, 1, 2, 3, 4, 5, 6, 7, 8]);
    indices[3 + second] = first;
    const positions = Float32Array.from({ length: 27 }, (_, i) => i * i);
    const shells = enumerateShells(positions, indices);
    expect(shells.map(({ triangles }) => triangles)).toEqual([[0, 1], [2]]);
    expect(shells).toEqual(shellsByGrowth(positions, indices));
  },
);

it('takes whole shells off as it did before', () => {
  const body = awkwardSurfaces();
  const mesh = stripMesh(body, G.Upper);
  const edits = new StripEdits(mesh);
  const gone = mesh.shells.filter(
    ({ id, triangles }) => id % 3 === 0 && edits.remove(triangles),
  );
  expect(gone.length).toBeGreaterThan(5);
  expect([bits(edits.apply(body)), bits(edits.removed(body))]).toEqual([
    '2c040fe0005cca36',
    'ded1f7af59d11820',
  ]);
});

it('finds the pieces in front of a plane as it did before', () => {
  const mesh = stripMesh(awkwardSurfaces(), G.Upper);
  const eligible = Uint8Array.from(mesh.shells, ({ id }) => id % 4);
  const pieces = [-1, 1].flatMap((sign) =>
    [-3, 0, 0.5, 1, 2, 9].map((depth) =>
      sliceHardware(mesh, depth, sign, eligible),
    ),
  );
  expect(pieces.map((p) => p.length)).toEqual([
    68, 12, 10, 8, 4, 0, 69, 60, 24, 11, 8, 0,
  ]);
  expect(bits(pieces)).toBe('4871f94f9e160bfe');
});

it('finds what an attachment touches as face by face', () => {
  const hull = awkwardSurfaces();
  const faces = hull
    .filter((s) => s.group === G.Lower)
    .flatMap(({ positions, indices }) =>
      Array.from({ length: indices.length / 3 }, (_, t) =>
        meshTree([{ positions, indices: indices.subarray(3 * t, 3 * t + 3) }]),
      ),
    );
  const shells = stripMesh(hull, G.Upper);
  const touching = shells.shells.map(({ id }) => {
    const tree = shellTree(shells, id);
    return [tree, faces.some((face) => crosses(tree, face))] as const;
  });
  expect(new Set(touching.map(([, touches]) => touches)).size).toBe(2);
  for (const [tree, touches] of touching)
    expect(attached(tree, G.Lower, hull)).toBe(touches);
});

it.each([
  ['x', 0, 1],
  ['x', 0, -1],
  ['y', 1, 1],
  ['y', 1, -1],
  ['z', 2, 1],
  ['z', 2, -1],
])(
  'tells a touch from a near miss along %s (axis %d, side %d)',
  (_, d, side) => {
    const attachment = meshTree([
      surface(G.Upper, M.Armor, [[0, 0, 0, 1, 1, 1]]),
    ]);
    // One rod pointing at the middle of a side, reaching in by `depth`.
    const rod = (depth: number) => {
      const block: [number, number, number, number, number, number] = [
        0.4, 0.4, 0.4, 0.2, 0.2, 0.2,
      ];
      block[d] = side > 0 ? 1 - depth : -2 + depth;
      block[d + 3] = 2;
      return [surface(G.Lower, M.Armor, [block satisfies Block])];
    };
    const found = [0.04, 0.001, 0, -0.001, -0.04].map((depth) => {
      const hull = rod(depth);
      const touches = attached(attachment, G.Lower, hull);
      expect(touches).toBe(crosses(attachment, meshTree(hull)));
      return touches;
    });
    expect([found[0], found[1], found[3], found[4]]).toEqual([
      true,
      true,
      false,
      false,
    ]);
  },
);

it('measures the section of a barrel as it did before', () => {
  const next = numbers(41);
  const corner = () => new Vector3(next() * 4 - 2, next() * 4 - 2, next());
  const faces = Array.from({ length: 200 }, (_, i): Face => {
    const [a, b] = [corner(), corner()];
    // Every fourth face has no area, and every fifth touches the plane.
    if (i % 5 === 0) a.y = 0.25;
    return [a, b, i % 4 ? corner() : a];
  });
  const contour: [number, number][] = [];
  const found = [0.25, -0, 9].map((depth) =>
    section(
      faces,
      new Vector3(0, 1, 0),
      depth,
      new Vector3(1, 0, 0),
      new Vector3(0, 0, 1),
      contour,
    ),
  );
  expect(found[2]).toBeUndefined();
  expect(bits([found, contour])).toBe('c362f11f672a7377');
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

  // Two blocks that end in the plane of `cut({})`, each open there on demand.
  const pair = (...open: readonly [boolean, boolean]) =>
    open.map((gap, i) => {
      const block = surface(G.Upper, M.Armor, [[-0.5, 3 * i, 0, 1, 1, 1]]);
      const { positions, indices } = block;
      return {
        ...block,
        indices: indices.filter((_index, at) => {
          const face = indices.subarray(at - (at % 3), at - (at % 3) + 3);
          return !gap || face.some((v) => positions[3 * v] !== 0.5);
        }),
      };
    });

  it('are excused only where the body was open before', () => {
    const count = (
      before: readonly [boolean, boolean],
      after: readonly [boolean, boolean],
    ) => {
      // The order of the pieces is no part of the answer.
      const [body, damaged] = [pair(...before), pair(...after)];
      const open = countOpenSeams(body, damaged, [cut({})]);
      expect(countOpenSeams(body, damaged.toReversed(), [cut({})])).toBe(open);
      return open;
    };
    expect(count([false, false], [true, true])).toBe(8);
    expect(count([true, true], [true, true])).toBe(0);
    expect(count([true, false], [true, true])).toBe(4);
    expect(count([true, false], [false, true])).toBe(4);
    expect(count([false, true], [true, false])).toBe(4);
  });

  it('are counted in the last of many planes too', () => {
    const elsewhere = Array.from({ length: 70 }, (_, i) =>
      cut({ plane: { point: [20 + i, 0, 0], normal: [1, 0, 0] } }),
    );
    for (const others of [0, 31, 32, 63, 64, 70])
      expect(
        countOpenSeams(pair(false, false), pair(true, false), [
          ...elsewhere.slice(0, others),
          cut({}),
        ]),
      ).toBe(4);
  });
});
