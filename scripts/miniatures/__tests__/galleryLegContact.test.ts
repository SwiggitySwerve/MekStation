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

import { registerTorsoCollars } from '../gallery/collarBounds';
import { galleryCutPlan } from '../gallery/cuts';
import { protectHipSockets } from '../gallery/cutsHip';
import { readGalleryJobs } from '../gallery/inputs';
import { readGalleryRoster } from '../gallery/rosters';
import { selectGalleryPrint } from '../gallery/selection';
import { frontFace } from '../gallery/stripCandidates';
import { stripMesh } from '../gallery/stripMesh';
import { ShellContacts } from '../gallery/stripSupports';
import { countOpenSeams } from '../gallery/verifySeams';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

type Body = readonly IMiniatureSurface[];
const sides = [
  [S.LEFT_TORSO, S.LEFT_UPPER_ARM],
  [S.RIGHT_TORSO, S.RIGHT_UPPER_ARM],
] as const;
function part(
  center: FrameVec3,
  dimensions: FrameVec3,
  material = M.Armor,
): IMiniatureSurface {
  const geometry = new BoxGeometry(...dimensions, 3).translate(...center);
  return {
    group: G.Lower,
    material,
    positions: new Float32Array(geometry.getAttribute('position').array),
    normals: new Float32Array(geometry.getAttribute('normal').array),
    indices: new Uint32Array(geometry.getIndex()!.array),
  };
}
const mockBody = [
  part([0, 0, 15], [18, 6, 4]),
  part([0, 0, 20], [12, 8, 10]),
  part([0, 4.5, 24], [4, 1, 2], M.Eye),
  ...[-1, 1].map((sign) => part([sign * 9, 0, 7], [4, 4, 14])),
  ...[-1, 1].map((sign) => part([sign * 8, 0, 21], [6, 4, 4], M.Weapon)),
];
const original = sides.flatMap((side, i) =>
  side.map((section, k): ISectionCut => {
    const sign = i ? 1 : -1;
    return {
      group: G.Lower,
      section,
      mode: Mode.CLIP_AND_CAP,
      plane: { point: [sign * (k ? 7 : 4), 0, 0], normal: [sign, 0, 0] },
      clipBounds: true,
      bounds: { lo: [i ? 0 : -11, -4, 12], hi: [i ? 11 : 0, 5, 25] },
    };
  }),
);

function proveSupports(
  body: Body,
  cuts: readonly ISectionCut[],
  rightSleeve?: FrameVec3,
) {
  const before = stripMesh(body, G.Lower);
  const floor = before.shells.filter((s) => s.lo[2] === 0);
  expect(floor).toHaveLength(2);
  const digest = surfaceDigest(body);
  const fitted = protectHipSockets(body, cuts, C.BIPED);
  for (const [i, [torso, arm]] of sides.entries()) {
    const sign = i ? 1 : -1;
    const pod = before.shells.find(
      (s) =>
        s.lo[2] > Math.max(...floor.map((f) => f.hi[2])) &&
        sign * (s.lo[0] + s.hi[0]) >
          2 * sign * cuts.find((c) => c.section === arm)!.plane.point[0],
    )!;
    const solo = segmentBodySurfaces(body, [arm], fitted);
    expect(solo.removedTriangles).toBe(pod.triangles.length);
    const omitted = sectionSubtree(torso, C.BIPED);
    const result = segmentBodySurfaces(body, omitted, fitted);
    expect(result.removedTriangles).toBeGreaterThan(solo.removedTriangles);
    expect(
      countOpenSeams(
        body,
        result.surfaces,
        fitted.filter((c) => omitted.includes(c.section)),
      ),
    ).toBe(0);
    const after = stripMesh(result.surfaces, G.Lower);
    const lostSleeve = rightSleeve && torso === S.RIGHT_TORSO;
    expect(after.shells).toHaveLength(
      before.shells.length - (lostSleeve ? 2 : 1),
    );
    const links = new ShellContacts(after);
    const supports = floor.map(({ lo, hi }) => {
      const leg = after.shells.find((s) => s.lo[0] === lo[0] && s.lo[2] === 0)!;
      expect(leg.lo).toEqual(lo);
      expect(leg.hi).toEqual(hi);
      expect(links.neighbors(leg.id)).toHaveLength(1);
      return links.neighbors(leg.id)[0];
    });
    expect(supports[0]).toBe(supports[1]);
    const hull = after.shells.find((s) =>
      s.triangles.some((t) => after.materialByTriangle[t] === M.Eye),
    )!;
    expect(links.neighbors(supports[0])).toContain(hull.id);
    expect(links.neighbors(hull.id)).toHaveLength(
      rightSleeve && !lostSleeve ? 3 : 2,
    );
    if (rightSleeve) {
      const [x, y, z] = rightSleeve;
      const hit = frontFace(after, undefined, x, z, 1);
      if (lostSleeve) expect(hit.depth).toBeLessThan(y);
      else {
        expect(hit.depth).toBeCloseTo(y, 4);
        expect(links.neighbors(hit.shell!)).toEqual([hull.id]);
      }
    }
  }
  expect(surfaceDigest(body)).toBe(digest);
}
it('preserves the entire ground-to-hull chain on both sides of a rigid biped', () => {
  proveSupports(mockBody, original);
});
it('leaves absent contacts, ambiguous arms, distal joints and other configurations alone', () => {
  const plan = (body: Body, cuts = original) =>
    protectHipSockets(body, cuts, C.BIPED);
  expect(plan(mockBody.slice(1))).toBe(original);
  expect(plan([...mockBody, part([8, 0, 23], [5, 3, 3])])).toBe(original);
  const distal = [...original, { ...original[1], section: S.LEFT_HAND }];
  expect(plan(mockBody, distal)).toBe(distal);
  expect(protectHipSockets(mockBody, original, C.QUAD)).toBe(original);
});
itWithModels(
  'keeps both Hornet legs intact and removes the whole selected pod on the two artist meshes',
  async () => {
    const {
      jobs: [job],
      recipes,
      directory,
    } = readGalleryJobs(['hornet-hnt-151']);
    const rosters = new Map();
    for (const id of job.body.variantIds)
      rosters.set(id, await readGalleryRoster(id, C.BIPED));
    const pick = selectGalleryPrint(job, recipes, rosters, directory);
    expect(pick.asset.id).toBe('hornet-hnt-171');
    for (const { original: artist, strip, paired } of [
      pick.board,
      pick.studio,
    ]) {
      proveSupports(artist, galleryCutPlan(artist, pick.geometry).refined);
      // Filling the launcher wells separates the sleeve from the hull.
      // As in measureLevel, register its torso cut before fitting the hips.
      const { surfaces: body } = strip;
      const { refined } = galleryCutPlan(body, pick.geometry);
      const cuts = registerTorsoCollars(body, refined, paired, C.BIPED);
      const rack = paired.filter((r) => r.openings === 5);
      expect(rack).toHaveLength(1);
      proveSupports(body, cuts, rack[0].center);
    }
  },
  90000,
);
