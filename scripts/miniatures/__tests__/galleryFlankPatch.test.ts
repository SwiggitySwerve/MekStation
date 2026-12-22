/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import {
  groupBounds,
  surfaceDigest,
} from '@/components/gameplay/miniatureAssets/surfaces';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import {
  SectionCutMode as Mode,
  type ISectionCut,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import {
  sectionSubtree,
  SectionId as S,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import { galleryCutPlan } from '../gallery/cuts';
import { repairFragments } from '../gallery/repairFragments';
import { StripEdits, stripMesh } from '../gallery/stripMesh';
import { shellTree } from '../gallery/stripShellGeometry';
import { ShellContacts } from '../gallery/stripSupports';
import { attached } from '../gallery/verifyFragments';
import { countOpenSeams } from '../gallery/verifySeams';
import { galleryPrintFixture } from './galleryPrint.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

function surface(
  group: G,
  points: number[][],
  indices: number[],
): IMiniatureSurface {
  return {
    group,
    material: M.Armor,
    positions: Float32Array.from(points.flat()),
    indices: Uint32Array.from(indices),
    normals: Float32Array.from(points.flatMap(() => [1, 0, 0])),
  };
}

// The flank closes a tetrahedron with the upper hull. It sits inside the
// lower part's bounding box but outside the actual tapered pelvis.
const rim = [
  [-3, -0.5, 3],
  [-3, 0.5, 3],
  [-3, 0, 4],
];
const patch = surface(G.Lower, rim, [0, 1, 2]);
const hull = surface(G.Upper, [...rim, [3, 0, 6]], [1, 0, 3, 2, 1, 3, 0, 2, 3]);
const base = surface(
  G.Lower,
  [
    [-5, -3, 0],
    [5, -3, 0],
    [0, 3, 0],
    [0, 0, 4],
  ],
  [0, 1, 2, 1, 0, 3, 2, 1, 3, 0, 2, 3],
);
const cuts = [S.LEFT_TORSO, S.LEFT_UPPER_ARM].map(
  (section, i): ISectionCut => ({
    section,
    group: G.Upper,
    mode: Mode.CLIP_AND_CAP,
    plane: { point: [i ? -4 : -2, 0, 0], normal: [-1, 0, 0] },
  }),
);

it('requires a complete and uniquely opposed seam with no actual leg support', () => {
  const fix = (...body: IMiniatureSurface[]) =>
    repairFragments(body, cuts, C.BIPED);
  expect(fix(base, patch, hull)?.repairs).toEqual([
    { section: S.LEFT_TORSO, shells: [1], triangles: 1 },
  ]);
  expect(
    fix(base, { ...patch, indices: patch.indices.slice().reverse() }, hull),
  ).toBeUndefined();
  expect(
    fix(base, patch, { ...hull, indices: hull.indices.slice(3) }),
  ).toBeUndefined();
  expect(
    fix(base, patch, {
      ...hull,
      indices: Uint32Array.from([...hull.indices, 1, 0, 3]),
    }),
  ).toBeUndefined();
  const strut = surface(
    G.Lower,
    [
      [-4, 0, 3.25],
      [-2, 0, 3.25],
      [-2, 0, 3.5],
    ],
    [0, 1, 2],
  );
  expect(fix(base, patch, hull, strut)).toBeUndefined();
});

const read = galleryPrintFixture(
  'thunderbolt-iic-unknown',
  C.BIPED,
  'thunderbolt-iic-standard',
);
itWithModels(
  'keeps the Thunderbolt IIC hip sliver with the left torso through arm and leg loss on both meshes',
  async () => {
    const print = await read();
    for (const level of ['studio', 'board'] as const) {
      const body = print[level].strip.surfaces;
      const before = surfaceDigest(body);
      const { refined } = galleryCutPlan(body, print.geometry);
      const lower = stripMesh(body, G.Lower);
      const waist = groupBounds(body, G.Lower).hi[2];
      const [lo, hi] = [S.LEFT_UPPER_ARM, S.LEFT_TORSO].map(
        (id) => refined.find((c) => c.section === id)!.plane.point[0],
      );
      const pieces = lower.shells.filter(
        (s) => s.hi[2] === waist && s.lo[0] > lo && s.hi[0] < hi,
      );
      expect(pieces).toHaveLength(1);
      const [piece] = pieces;
      expect(piece.triangles).toHaveLength(level === 'studio' ? 35 : 29);
      expect(new ShellContacts(lower).neighbors(piece.id)).toEqual([]);
      const tree = shellTree(lower, piece.id);
      expect(attached(tree, G.Upper, body)).toBe(true);
      const fit = repairFragments(body, refined, C.BIPED);
      expect(fit?.repairs).toEqual([
        {
          section: S.LEFT_TORSO,
          shells: [piece.id],
          triangles: piece.triangles.length,
        },
      ]);
      expect(fit!.cuts).toEqual(refined);
      const edit = new StripEdits(lower);
      expect(edit.remove(piece.triangles)).toBe(true);
      const untouched = edit.apply(body);
      const expected = [
        ...untouched,
        ...edit.removed(body).map((s) => ({ ...s, group: G.Upper })),
      ];
      expect(surfaceDigest(fit!.surfaces)).toEqual(surfaceDigest(expected));
      for (const section of [
        S.LEFT_TORSO,
        S.RIGHT_TORSO,
        S.LEFT_UPPER_ARM,
        S.LEFT_THIGH,
      ]) {
        const omitted = sectionSubtree(section, C.BIPED);
        const selected = refined.filter((c) => omitted.includes(c.section));
        const result = segmentBodySurfaces(
          fit!.surfaces,
          omitted,
          refined,
        ).surfaces;
        expect(countOpenSeams(fit!.surfaces, result, selected)).toBe(0);
        expect(attached(tree, G.Upper, result)).toBe(section !== S.LEFT_TORSO);
        expect(attached(tree, G.Lower, result)).toBe(false);
        if (section === S.LEFT_TORSO) {
          const plain = segmentBodySurfaces(
            untouched,
            omitted,
            refined,
          ).surfaces;
          expect(surfaceDigest(result)).toEqual(surfaceDigest(plain));
        }
      }
      expect(surfaceDigest(body)).toEqual(before);
    }
  },
  90000,
);
