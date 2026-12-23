/**
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';

import { segmentBodySurfaces } from '../bodySegmentation';
import { leaveScraps } from '../cutScraps';
import { type ISectionCut, SectionCutMode } from '../hardpoints';
import { openInPlane } from '../openInPlane';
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
/** What is left of the meshes that a cut leaves with and without the repair. */
const leave = (
  surfaces: readonly IMiniatureSurface[],
  plain: readonly IMiniatureSurface[] | undefined,
  {
    alone = surfaces,
    by = cut,
    before = [] as readonly IMiniatureSurface[],
  } = {},
) => {
  const result = (mesh: readonly IMiniatureSurface[]) => ({
    surfaces: [...mesh],
    plain,
    removedTriangles: 0,
    capTriangles: 0,
  });
  return leaveScraps(before, result(surfaces), by, result(alone));
};
const triangles = (mesh: readonly IMiniatureSurface[]) =>
  mesh.reduce((n, s) => n + s.indices.length / 3, 0);
/** The triangles as sorted lists of corners, whatever surface they are in. */
const faces = (mesh: readonly IMiniatureSurface[]) =>
  mesh
    .flatMap((s) =>
      Array.from({ length: s.indices.length / 3 }, (_, t) =>
        [0, 1, 2]
          .map((k) => {
            const v = 3 * s.indices[3 * t + k];
            return Array.from(s.positions.subarray(v, v + 3)).join();
          })
          .join(' '),
      ),
    )
    .sort();

it('leaves a shell open that is thin behind its cut face', () => {
  // Faces of 4 x 4, so a scrap is thinner than 0.35 x 4.
  const [thin, thick] = [1.3, 1.5].map((d) => box([1 - d, 0, 0], [1, 4, 4]));
  expect(faces(leave(thin, open(thin)))).toEqual(faces(open(thin)));
  expect(leave(thick, open(thick))).toEqual(thick);
});

it('closes the hull beside a scrap', () => {
  const hull = box([-4, 0, 0], [1, 4, 4]);
  const scrap = box([0.5, 10, 0], [1, 14, 4]);
  const plain = open([...hull, ...scrap]);
  expect(faces(leave([...hull, ...scrap], plain))).toEqual(
    faces([...hull, ...open(scrap)]),
  );
});

it('keeps the part of a cap that a scrap has without the repair', () => {
  const scrap = box([0.5, 0, 0], [1, 4, 4]);
  const cap: IMiniatureSurface = {
    group: G.Upper,
    material: M.Frame,
    positions: new Float32Array([1, 0, 0, 1, 4, 0, 1, 4, 2, 1, 0, 2]),
    normals: new Float32Array(12).fill(1),
    indices: new Uint32Array([0, 1, 2, 0, 2, 3]),
  };
  const plain = [...open(scrap), cap];
  expect(faces(leave(scrap, plain))).toEqual(faces(plain));
});

it.each([
  [3e-6, 10],
  [3e-5, 12],
])('counts a face as cut only within the tolerance (%s off)', (off, left) => {
  // The tolerance is a share of the largest coordinate, which is 4 here.
  const scrap = box([0.5, 0, 0], [1, 4, 4]);
  const plane = { ...cut.plane, point: [1 - 4 * off, 0, 0] as const };
  const mesh = leave(scrap, open(scrap), { by: { ...cut, plane } });
  expect(triangles(mesh)).toBe(left);
});

it('measures along a tilted cut, wherever its point lies', () => {
  /** Lean the mesh, and its cut face with it, to the right as it goes up. */
  const lean = (mesh: readonly IMiniatureSurface[]) =>
    mesh.map((s) => ({
      ...s,
      positions: s.positions.map((v, i) =>
        i % 3 ? v : v + s.positions[i + 2] / 2,
      ),
    }));
  for (const z of [0, 40])
    for (const [depth, left] of [
      [0.5, 10],
      [5, 12],
    ]) {
      const mesh = box([1 - depth, 0, 0], [1, 4, 4]);
      const by: ISectionCut = {
        ...cut,
        plane: { point: [1 + z / 2, 7, z], normal: [1, 0, -0.5] },
      };
      expect(triangles(leave(lean(mesh), lean(open(mesh)), { by }))).toBe(left);
    }
});

it('leaves the other half of the body alone', () => {
  const legs = box([0.5, 0, 0], [1, 4, 4], { group: G.Lower });
  const hull = box([-4, 0, 0], [1, 4, 4]);
  const far = box([0.5, 10, 0], [1, 14, 4]);
  expect(leave(legs, open(legs))).toEqual(legs);
  expect(
    faces(
      leave([...legs, ...hull, ...far], [...legs, ...open([...hull, ...far])]),
    ),
  ).toEqual(faces([...legs, ...hull, ...open(far)]));
});

it('finds a scrap in a surface that it shares, and drops unused points', () => {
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
  const left = leave(joined, open(joined));
  expect(faces(left)).toEqual(faces([...hull, ...open(scrap)]));
  for (const s of left) {
    expect(new Set(s.indices).size).toBe(s.positions.length / 3);
    expect(s.normals).toHaveLength(s.positions.length);
  }
});

it('closes a scrap that is welded to a thick shell', () => {
  // They share the corner line at y = 4.
  const mesh = [...box([-4, 0, 0], [1, 4, 4]), ...box([1, 4, 0], [0.5, 8, 4])];
  expect(leave(mesh, open(mesh))).toEqual(mesh);
});

it('loses nothing where only the repair parts a scrap from the hull', () => {
  const hull = box([-4, 0, 0], [1, 4, 4]);
  const scrap = box([0.5, 10, 0], [1, 14, 4]);
  const mesh = [...hull, ...scrap];
  // Without the repair, a sliver of the cap joins the two.
  const sliver: IMiniatureSurface = {
    group: G.Upper,
    material: M.Frame,
    positions: new Float32Array([1, 4, 0, 1, 4, 4, 1, 10, 0]),
    normals: new Float32Array(9).fill(1),
    indices: new Uint32Array([0, 1, 2]),
  };
  expect(leave(mesh, [...open(mesh), sliver])).toEqual(mesh);
});

it('counts only the faces that look out of the cut', () => {
  const back: IMiniatureSurface = {
    group: G.Upper,
    material: M.Frame,
    positions: new Float32Array([1, 0, 0, 1, 0, 4, 1, 4, 4]),
    normals: new Float32Array(9).fill(1),
    indices: new Uint32Array([0, 1, 2]),
  };
  const [thin, thick] = [1.3, 1.5].map((d) => [
    ...box([1 - d, 0, 0], [1, 4, 4]),
    back,
  ]);
  expect(faces(leave(thin, open(thin)))).toEqual(faces(open(thin)));
  expect(leave(thick, open(thick))).toEqual(thick);
});

it('loses nothing where a row of scraps leads to the hull', () => {
  const hull = box([-4, 0, 0], [1, 4, 4]);
  const near = box([0.5, 10, 0], [1, 14, 4]);
  const far = box([0.5, 20, 0], [1, 24, 4]);
  const mesh = [...far, ...near, ...hull];
  const sliver = (...positions: number[]): IMiniatureSurface => ({
    group: G.Upper,
    material: M.Frame,
    positions: new Float32Array(positions),
    normals: new Float32Array(9).fill(1),
    indices: new Uint32Array([0, 1, 2]),
  });
  // Without the repair, the near scrap is in two pieces: one is joined to the
  // far scrap, the other to the hull.
  const plain = [
    ...open(far),
    sliver(1, 20, 0, 1, 20, 4, 1, 14, 0),
    ...open(hull),
    sliver(1, 4, 0, 1, 4, 4, 1, 10, 0),
  ];
  expect(leave(mesh, plain)).toEqual(mesh);
});

it('keeps the plain cut where only the cap of a scrap was a gain', () => {
  const hull = box([-4, 0, 0], [1, 4, 4]);
  const scrap = box([0.5, 10, 0], [1, 20, 10]);
  // The repair closes the scrap, but opens the hull.
  const plain = [...hull, ...open(scrap)];
  expect(leave([...open(hull), ...scrap], plain)).toEqual(plain);
});

it('does not count a hole that was there before the cut as a gain', () => {
  const hull = box([-4, 0, 0], [1, 4, 4]);
  const scrap = box([0.5, 10, 0], [1, 14, 4]);
  const before = [...open(hull), ...scrap];
  const plain = open(before);
  expect(leave([...hull, ...scrap], plain, { before })).toEqual(plain);
});

it('measures what a cut opens, not what was open before it', () => {
  const mesh = box([-4, 0, 0], [1, 4, 4]);
  expect(openInPlane(mesh, open(mesh), cut)).toBeCloseTo(16);
  expect(openInPlane(open(mesh), open(mesh), cut)).toBe(0);
  expect(openInPlane(open(mesh), mesh, cut)).toBe(0);
  // A hole elsewhere, and one in the other half, are not of this cut.
  const away = { ...cut, plane: { ...cut.plane, point: [0, 0, 0] as const } };
  expect(openInPlane(mesh, open(mesh), away)).toBe(0);
  const legs = box([-4, 0, 0], [1, 4, 4], { group: G.Lower });
  expect(openInPlane(legs, open(legs), cut)).toBe(0);
});

it('leaves one surface of each material', () => {
  const hull = box([-4, 0, 0], [1, 4, 4]);
  const scrap = box([0.5, 10, 0], [1, 14, 4]);
  const mesh = [...hull, ...scrap];
  expect(leave(mesh, open(mesh))).toHaveLength(1);
});

it('decides by what the cut leaves of the intact body', () => {
  const hull = box([-4, 0, 0], [1, 4, 4]);
  const scrap = box([0.5, 10, 0], [1, 14, 4]);
  const alone = [...hull, ...scrap];
  // Another lost section took all but a thin slice of the hull.
  const slice = box([0.5, 0, 0], [1, 4, 4]);
  expect(leave(slice, open(slice), { alone })).toEqual(slice);
  // The cap of another cut can join the scrap to the hull.
  const joint: IMiniatureSurface = {
    group: G.Upper,
    material: M.Frame,
    positions: new Float32Array([1, 4, 0, 1, 4, 4, 1, 10, 0]),
    normals: new Float32Array(9).fill(1),
    indices: new Uint32Array([0, 1, 2]),
  };
  const joined = [...alone, joint];
  expect(leave(joined, open(joined), { alone })).toEqual(joined);
  // A piece that has no point of the intact body is not known to be a scrap.
  const other = [...hull, ...box([0.5, 20, 0], [1, 24, 4])];
  expect(leave(other, open(other), { alone })).toEqual(other);
});

describe('a lost section', () => {
  const hull = box([-4, 0, 0], [3, 4, 4], { shift: 2 ** -21 });
  const arm = box([0.5, 10, 0], [3, 14, 4]);
  const torn = box([0.5, 10, 0], [3, 14, 4], { shift: 2 ** -20 });
  const lose = (mesh: readonly IMiniatureSurface[], repair: boolean) =>
    segmentBodySurfaces(mesh, [cut.section], [cut], { repair }).surfaces;
  /** The parts of a mesh behind y = 9, where the scrap is, and before it. */
  const part = (mesh: readonly IMiniatureSurface[], scrap: boolean) =>
    faces(mesh).filter((f) =>
      f.split(' ').every((p) => +p.split(',')[1] > 9 === scrap),
    );

  it('closes the hull and leaves its scraps as they are', () => {
    const [plain, repaired] = [false, true].map((r) =>
      lose([...hull, ...torn], r),
    );
    expect(part(repaired, true)).toEqual(part(plain, true));
    expect(part(repaired, false).length).toBeGreaterThan(
      part(plain, false).length,
    );
  });

  it('stays as it is where closing the hull opens more of its scraps', () => {
    // Plates lie against three sides of the hull. Their open edges and those of
    // the hull run along the same lines, so a cap on the hull alone bares them.
    const shift = 2 ** -21;
    const plates = [
      box([0.7, 4, -2], [3, 6, 6], { shift }),
      box([0.7, -2, -2], [3, 0, 6], { shift }),
      box([0.7, 0.125, 4], [3, 3.875, 6], { shift }),
    ].flat();
    const mesh = [...hull, ...plates];
    const [plain, repaired] = [false, true].map((r) => lose(mesh, r));
    expect(faces(repaired)).toEqual(faces(plain));
    const closed = lose(hull, true);
    expect(openInPlane(hull, closed, cut)).toBe(0);
    expect(
      openInPlane(mesh, [...closed, ...lose(plates, false)], cut),
    ).toBeGreaterThan(openInPlane(mesh, plain, cut));
  });

  it('judges the gain against the mesh as it was before the cut', () => {
    // Against nothing, every rim counts as opened by the cut, and the plain
    // cut wins with its hole.
    const mesh = [
      ...open(box([-3, 4, -6], [1, 8, -4])),
      ...box([0.5, 0, 0], [3, 10, 4]),
      ...box([-1, 4, -4], [3, 6, 4], { shift: 2 ** -21 }),
      ...open(box([0.5, 4, -8], [1, 6, 4])),
    ];
    expect(openInPlane(mesh, lose(mesh, false), cut)).toBeGreaterThan(0);
    expect(openInPlane(mesh, lose(mesh, true), cut)).toBe(0);
  });

  it('changes nothing where the plain cut closes', () => {
    const whole = [...box([-4, 0, 0], [3, 4, 4]), ...arm];
    expect(lose(whole, true)).toEqual(lose(whole, false));
  });

  it('leaves a scrap as it is that is no longer thin beside another lost part', () => {
    // What the first cut leaves of the scrap is thick for its small cut face.
    const first: ISectionCut = {
      ...cut,
      section: SectionId.HEAD,
      plane: { point: [0, 13.6, 0], normal: [0, -1, 0] },
    };
    const lost = [SectionId.HEAD, cut.section];
    const [plain, repaired] = [false, true].map(
      (repair) =>
        segmentBodySurfaces([...hull, ...torn], lost, [first, cut], { repair })
          .surfaces,
    );
    expect(faces(repaired)).toEqual(faces(plain));
    // On its own, the same rest is closed.
    const rest = segmentBodySurfaces(torn, [first.section], [first]).surfaces;
    expect(triangles(lose(rest, true))).toBeGreaterThan(triangles(plain));
  });
});
