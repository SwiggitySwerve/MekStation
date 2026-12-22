/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import {
  groupBounds,
  surfaceDigest,
} from '@/components/gameplay/miniatureAssets/surfaces';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import { pointKey } from '@/components/gameplay/miniatureHierarchy/bodySegmentationClip';
import {
  SectionCutMode as Mode,
  type ISectionCut,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import {
  SectionId as S,
  sectionSubtree,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import type { IRemoval } from '../gallery/types';

import { registerTorsoCollars } from '../gallery/collarBounds';
import { fitGalleryCuts, refineGalleryCuts } from '../gallery/cuts';
import { registerTorsoAttachments } from '../gallery/cutsAttachments';
import { clearArmShards } from '../gallery/cutsShard';
import { readGalleryJobs } from '../gallery/inputs';
import { registerPodShoulders } from '../gallery/podBounds';
import { repairFragments } from '../gallery/repairFragments';
import { registerRoofLaunchers } from '../gallery/roofLaunchers';
import { readGalleryRoster } from '../gallery/rosters';
import { selectGalleryPrint } from '../gallery/selection';
import { stripMesh, type IStripMesh } from '../gallery/stripMesh';
import {
  attached,
  fragmentTree,
  supportedFragments,
} from '../gallery/verifyFragments';
import { countOpenSeams } from '../gallery/verifySeams';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

type Body = readonly IMiniatureSurface[];
const lower = (s: Pick<IMiniatureSurface, 'group'>) => s.group === G.Lower;
const upper = (s: IMiniatureSurface) => s.group === G.Upper;

/** Preserve every colored corner of the moving detail, including the
 * original face order, winding and smooth normals on paint boundaries. */
function corners(body: Body, keep: (triangle: number) => boolean) {
  const result: (string | number)[] = [];
  let triangle = 0;
  for (const { positions, indices, normals, material } of body) {
    for (let i = 0; i < indices.length; i += 3, triangle++) {
      if (!keep(triangle)) continue;
      result.push(material);
      for (const v of indices.subarray(i, i + 3)) {
        result.push(...positions.subarray(v * 3, v * 3 + 3));
        result.push(...normals.subarray(v * 3, v * 3 + 3));
      }
    }
  }
  return result;
}

/** Shift one rim vertex in every paint island. The limb is still in contact,
 * but the two sides no longer form an exact reverse-wound seam. */
function brokenRim(body: Body, mesh: IStripMesh, ids: readonly number[]) {
  const waist = groupBounds(body, G.Lower).hi[2];
  const v = ids
    .flatMap((id) => mesh.shells[id].triangles)
    .flatMap((t) => Array.from(mesh.indices.subarray(3 * t, 3 * t + 3)))
    .find((i) => mesh.positions[3 * i + 2] === waist)!;
  expect(v).toBeDefined();
  const [x, y] = mesh.positions.subarray(3 * v, 3 * v + 2);
  return body.map((s) => {
    if (!lower(s)) return s;
    const p = s.positions.slice();
    for (let i = 0; i < p.length; i += 3) {
      if (p[i] === x && p[i + 1] === y && p[i + 2] === waist) p[i] += 0.001;
    }
    return { ...s, positions: p };
  });
}

/** The opposite arm carries a gun instead of a hand. The barrel, elbow
 * and shoulder separate at disjoint joints. Both wings must survive losing
 * the gun arm alone, even where their boxes overlap the shoulder. */
function gunLoss(
  body: Body,
  original: readonly ISectionCut[],
  paired: readonly IRemoval[],
  counts: readonly number[],
  winged: boolean,
) {
  const collars = registerTorsoCollars(body, original, paired, C.BIPED);
  const pods = registerPodShoulders(body, collars, paired);
  const attachedCuts = registerTorsoAttachments(body, pods, paired, C.BIPED);
  const before = registerRoofLaunchers(body, attachedCuts, paired, C.BIPED);
  const cuts = clearArmShards(body, before, C.BIPED);
  const mesh = stripMesh(body, G.Upper);
  const low = surfaceDigest(body.filter(lower));
  const vertices = (m: IStripMesh, rightOnly: boolean) => {
    const points = new Set<string>();
    for (const s of m.shells) {
      if (rightOnly && s.lo[0] <= 0) continue;
      for (const t of s.triangles)
        for (const v of m.indices.subarray(3 * t, 3 * t + 3))
          points.add(
            pointKey(
              m.positions[3 * v],
              m.positions[3 * v + 1],
              m.positions[3 * v + 2],
            ),
          );
    }
    return points;
  };
  const right = vertices(mesh, true);
  const outer = groupBounds(body, G.Upper).lo[0];
  const wings = mesh.shells.filter((s) => s.hi[1] < 0 && s.lo[0] === outer);
  if (winged) expect(wings).toHaveLength(1);
  const [leftForearm, leftArm] = [S.LEFT_FOREARM, S.LEFT_UPPER_ARM];
  expect(
    cuts.filter((c) => c.section !== leftArm && c.section !== leftForearm),
  ).toEqual(
    before.filter((c) => c.section !== leftArm && c.section !== leftForearm),
  );
  for (const [i, section] of [leftForearm, leftArm, S.LEFT_TORSO].entries()) {
    const omitted = sectionSubtree(section, C.BIPED);
    const active = cuts.filter((c) => omitted.includes(c.section));
    const result = segmentBodySurfaces(body, omitted, active).surfaces;
    expect(countOpenSeams(body, result, active)).toBe(0);
    expect(surfaceDigest(result.filter(lower))).toBe(low);
    const after = stripMesh(result, G.Upper);
    // The horizontal collar clip can subdivide retained opposite-side
    // triangles. Every original corner must still be present.
    const kept = vertices(after, false);
    expect([...right].filter((v) => !kept.has(v))).toEqual([]);
    if (i < counts.length) {
      const own = cuts.find((c) => c.section === section)!;
      expect(own.mode).toBe(Mode.REMOVE_SHELLS);
      expect(mesh.shells.length - after.shells.length).toBe(counts[i]);
      expect(
        surfaceDigest(segmentBodySurfaces(body, [section], [own]).surfaces),
      ).toBe(surfaceDigest(result));
      const lowestOnLeft = (m: IStripMesh) =>
        Math.min(...m.shells.filter((s) => s.hi[0] < 0).map((s) => s.lo[2]));
      expect(lowestOnLeft(after)).toBeGreaterThan(lowestOnLeft(mesh));
      for (const wing of wings)
        expect(
          after.shells.some(
            (s) =>
              s.lo[0] === wing.lo[0] &&
              s.triangles.length === wing.triangles.length,
          ),
        ).toBe(true);
    }
  }
}

for (const [id, model, owner, counts, gunCounts] of [
  [
    'hatamoto-kaze-htm-27v',
    'hatamoto-kaze-htm-27v',
    S.RIGHT_HAND,
    [31, 36, 78],
    undefined,
  ],
  [
    'hatamoto-godai-htm-30z',
    'hatamoto-godai-htm-30z',
    S.RIGHT_FOREARM,
    [31, 35, 77],
    [2, 44],
  ],
  // Two removable cannons and both support tabs leave the wrist and
  // shoulder with eight and eleven retained shells respectively.
  ['shrike-unknown', 'shrike-2', S.RIGHT_HAND, [11, 21, 24], [8, 11]],
] as const) {
  itWithModels(
    'keeps the reaching arm together through damage on both meshes of ' + model,
    async () => {
      const {
        jobs: [job],
        recipes,
        directory,
      } = readGalleryJobs([id]);
      const rosters = new Map();
      for (const variant of job.body.variantIds)
        rosters.set(variant, await readGalleryRoster(variant, C.BIPED));
      const print = selectGalleryPrint(job, recipes, rosters, directory);
      expect(print.asset.id).toBe(model);
      for (const { strip, paired } of [print.studio, print.board]) {
        if (model === 'shrike-2') {
          // The studio knuckle was mistaken for a right torso barrel.
          expect(
            strip.removals.some(
              (r) => r.location === L.RIGHT_TORSO && r.center[1] > 14,
            ),
          ).toBe(false);
          if (!strip.removals.some((r) => r.location === L.RIGHT_TORSO))
            expect(
              strip.warnings.some((w) =>
                w.startsWith('strip-unresolved:Right Torso:front:'),
              ),
            ).toBe(true);
        }
        const body = strip.surfaces;
        const original = surfaceDigest(body);
        const seed = fitGalleryCuts(body, print.geometry);
        const cuts = refineGalleryCuts(body, print.geometry, seed);
        const loose = supportedFragments(body).filter(lower);
        expect(loose).toHaveLength(1);
        const { shells } = loose[0];
        const legs = stripMesh(body, G.Lower);
        const triangles = new Set(
          shells.flatMap((i) => legs.shells[i].triangles),
        );
        const repair = repairFragments(body, cuts, C.BIPED);
        expect(repair?.repairs).toEqual([
          { section: owner, shells, triangles: triangles.size },
        ]);
        const { surfaces, cuts: revised } = repair!;
        expect(supportedFragments(surfaces).filter(lower)).toHaveLength(0);
        expect(surfaceDigest(body)).toBe(original);
        const top = surfaces.filter(upper);
        expect(surfaceDigest(top.slice(0, body.filter(upper).length))).toBe(
          surfaceDigest(body.filter(upper)),
        );
        const detail = top.slice(body.filter(upper).length);
        expect(corners(detail, () => true)).toEqual(
          corners(body.filter(lower), (t) => triangles.has(t)),
        );
        const mesh = stripMesh(surfaces, G.Upper);
        const lowerDigest = surfaceDigest(surfaces.filter(lower));
        const parent = [
          S.RIGHT_HAND,
          S.RIGHT_FOREARM,
          S.RIGHT_UPPER_ARM,
          S.RIGHT_TORSO,
        ];
        for (const [i, section] of parent.entries()) {
          const omitted = sectionSubtree(section, C.BIPED);
          const active = revised.filter((cut) => omitted.includes(cut.section));
          const result = segmentBodySurfaces(surfaces, omitted, active);
          expect(countOpenSeams(surfaces, result.surfaces, active)).toBe(0);
          expect(surfaceDigest(result.surfaces.filter(lower))).toBe(
            lowerDigest,
          );
          expect(groupBounds(result.surfaces, G.Upper).lo[0]).toBe(
            groupBounds(surfaces, G.Upper).lo[0],
          );
          const held = attached(
            fragmentTree(
              legs,
              shells.map((s) => legs.shells[s]),
            ),
            G.Upper,
            result.surfaces,
          );
          expect(held).toBe(
            section === S.RIGHT_HAND && owner === S.RIGHT_FOREARM,
          );
          if (i < counts.length) {
            const cut = revised.find((c) => c.section === section)!;
            expect(cut.mode).toBe(Mode.REMOVE_SHELLS);
            const independent = segmentBodySurfaces(surfaces, [section], [cut]);
            expect(surfaceDigest(independent.surfaces)).toBe(
              surfaceDigest(result.surfaces),
            );
            expect(
              mesh.shells.length -
                stripMesh(result.surfaces, G.Upper).shells.length,
            ).toBe(counts[i]);
          }
        }
        expect(
          repairFragments(brokenRim(body, legs, shells), cuts, C.BIPED),
        ).toBeUndefined();
        if (gunCounts)
          gunLoss(surfaces, revised, paired, gunCounts, model === 'shrike-2');
      }
    },
    90000,
  );
}
