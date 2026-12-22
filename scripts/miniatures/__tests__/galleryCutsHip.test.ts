/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { BoxGeometry } from 'three';

import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { FrameVec3 } from '@/components/gameplay/miniatureHierarchy/frames';

import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import {
  SectionCutMode as Mode,
  type ISectionCut,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import {
  SectionId as S,
  sectionSubtree,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import { fitGalleryCuts, refineGalleryCuts } from '../gallery/cuts';
import { protectHipSockets } from '../gallery/cutsHip';
import { readGalleryJobs } from '../gallery/inputs';
import { repairLegs } from '../gallery/repairLegs';
import { readGalleryRoster } from '../gallery/rosters';
import { selectGalleryPrint } from '../gallery/selection';
import { stripMesh } from '../gallery/stripMesh';
import { attached, fragmentTree } from '../gallery/verifyFragments';
import { countOpenSeams } from '../gallery/verifySeams';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

type Body = readonly IMiniatureSurface[];
function box(
  group: G,
  center: FrameVec3,
  dimensions: FrameVec3,
  material = M.Armor,
): IMiniatureSurface {
  const mesh = new BoxGeometry(...dimensions).translate(...center);
  return {
    group,
    material,
    positions: new Float32Array(mesh.getAttribute('position').array),
    normals: new Float32Array(mesh.getAttribute('normal').array),
    indices: new Uint32Array(mesh.getIndex()!.array),
  };
}

const sides = [
  [S.LEFT_TORSO, S.LEFT_UPPER_ARM, S.LEFT_FOREARM, S.LEFT_HAND, S.LEFT_THIGH],
  [
    S.RIGHT_TORSO,
    S.RIGHT_UPPER_ARM,
    S.RIGHT_FOREARM,
    S.RIGHT_HAND,
    S.RIGHT_THIGH,
  ],
];
const selectors = sides.flatMap((ids, i) =>
  ids.map((section, j): ISectionCut => {
    const sign = i ? 1 : -1;
    if (j === 4)
      return {
        group: G.Lower,
        section,
        mode: Mode.REMOVE_SHELLS,
        plane: { point: [0, 0, 11], normal: [0, 0, -1] },
        bounds: { lo: [i ? 0 : -12, -10, 0], hi: [i ? 12 : 0, 10, 14] },
      };
    return {
      group: G.Upper,
      section,
      mode: Mode.CLIP_AND_CAP,
      plane:
        j < 2
          ? { point: [sign * (j ? 8 : 4), 0, 0], normal: [sign, 0, 0] }
          : { point: [0, j === 2 ? 4 : 9, 0], normal: [0, 1, 0] },
      ...(j >= 2
        ? {
            clipBounds: true,
            bounds: {
              lo: [i ? 8 : -12, -10, 5] as const,
              hi: [i ? 12 : -8, 20, 30] as const,
            },
          }
        : {}),
    };
  }),
);
const glass = box(G.Upper, [0, 8, 25], [5, 1, 2], M.Eye);
const hull = box(G.Upper, [0, -1, 22.5], [24, 18, 15]);
const arms = [-1, 1].map((sign) =>
  box(G.Upper, [sign * 6, 10.5, 11], [3, 19, 12], M.Frame),
);
const leg = (x: number, y = -6) => box(G.Lower, [x, y, 8.5], [3, 4, 17]);
const body = [glass, hull, ...arms, leg(-9), leg(9)];
const plan = (parts: Body, selected = selectors) =>
  protectHipSockets(parts, selected, C.BIPED);

it('protects paired rear sockets while removing only the selected forward claw', () => {
  const fitted = plan(body);
  for (const [i, side] of sides.entries()) {
    const after = segmentBodySurfaces(
      body,
      sectionSubtree(side[0], C.BIPED),
      fitted,
    ).surfaces;
    expect(hasClaw(body, i ? 1 : -1)).toBe(true);
    const lower = stripMesh(body, G.Lower);
    expect(
      attached(fragmentTree(lower, [lower.shells[i]]), G.Upper, after),
    ).toBe(true);
    expect(hasClaw(after, i ? 1 : -1)).toBe(false);
    expect(hasClaw(after, i ? -1 : 1)).toBe(true);
  }
});
it('leaves incomplete evidence, forward hips, missing sockets and non-bipeds unchanged', () => {
  const incomplete = selectors.slice(1);
  expect(plan(body, incomplete)).toBe(incomplete);
  expect(plan(body.slice(0, -1))).toBe(selectors);
  expect(plan([...body.slice(0, -1), leg(9, 4)])).toBe(selectors);
  expect(plan([...body.slice(0, -1), leg(9, -18)])).toBe(selectors);
  expect(plan(body.slice(1))).toBe(selectors);
  expect(protectHipSockets(body, selectors, C.QUAD)).toBe(selectors);
});

const hasClaw = (body: Body, sign: number) =>
  body.some(
    (s) =>
      s.group === G.Upper &&
      s.indices.some(
        (v) =>
          sign * s.positions[v * 3] > 5 &&
          s.positions[v * 3 + 1] > 16 &&
          s.positions[v * 3 + 2] < 24,
      ),
  );

itWithModels(
  'keeps both Hermit Crab hip joints attached to the hull when either forward claw or side torso is lost',
  async () => {
    const {
      jobs: [job],
      recipes,
      directory,
    } = readGalleryJobs(['hermit-crab-hmc-13']);
    const rosters = new Map();
    for (const id of job.body.variantIds)
      rosters.set(id, await readGalleryRoster(id, C.BIPED));
    const pick = selectGalleryPrint(job, recipes, rosters, directory);
    expect(pick.asset.id).toBe('hermit-crab-reinforced-joints');
    const { geometry } = pick;
    for (const { strip } of [pick.studio, pick.board]) {
      const seed = fitGalleryCuts(strip.surfaces, geometry);
      const refined = refineGalleryCuts(strip.surfaces, geometry, seed);
      const repaired = repairLegs(strip.surfaces, refined, C.BIPED)!;
      const { surfaces: body, cuts } = repaired;
      const digest = surfaceDigest(body);
      const mesh = stripMesh(body, G.Lower);
      const fitted = protectHipSockets(body, cuts, C.BIPED);
      const eyes = (surfaces: Body) =>
        surfaceDigest(surfaces.filter((s) => s.material === M.Eye));
      const lower = body.filter((s) => s.group === G.Lower);
      const supports = [-1, 1].map((sign) => {
        const leg = mesh.shells.find(
          (s) => s.lo[2] < 1 && s.hi[2] > 25 && sign * (s.lo[0] + s.hi[0]) > 0,
        )!;
        const tree = fragmentTree(mesh, [leg]);
        expect(attached(tree, G.Upper, body)).toBe(true);
        return tree;
      });
      for (const [side, chain] of sides.entries()) {
        const sign = side ? 1 : -1;
        expect(hasClaw(body, sign)).toBe(true);
        const sizes = [];
        for (const section of chain.slice(0, 4)) {
          const omitted = sectionSubtree(section, C.BIPED);
          const result = segmentBodySurfaces(body, omitted, fitted);
          const after = result.surfaces;
          expect(
            supports.map((tree) => attached(tree, G.Upper, after)),
          ).toEqual([true, true]);
          expect(hasClaw(after, sign)).toBe(false);
          expect(hasClaw(after, -sign)).toBe(true);
          expect(eyes(after)).toBe(eyes(body));
          expect(
            after
              .filter((s) => s.group === G.Lower)
              .every((s, i) => s === lower[i]),
          ).toBe(true);
          expect(
            countOpenSeams(
              body,
              after,
              fitted.filter((c) => omitted.includes(c.section)),
            ),
          ).toBe(0);
          sizes.push(result.removedTriangles);
        }
        expect(sizes[3]).toBeGreaterThan(0);
        for (let i = 1; i < sizes.length; i++)
          expect(sizes[i - 1]).toBeGreaterThan(sizes[i]);
      }
      expect(surfaceDigest(body)).toBe(digest);
    }
  },
  90000,
);
