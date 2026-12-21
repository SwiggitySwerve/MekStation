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
  legChainsForConfiguration,
  sectionSubtree,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import { fitGalleryCuts, refineGalleryCuts } from '../gallery/cuts';
import { retryStride } from '../gallery/cutsStride';
import { readGalleryJobs } from '../gallery/inputs';
import { readGalleryRoster, type IGalleryRoster } from '../gallery/rosters';
import { selectGalleryPrint } from '../gallery/selection';
import { countOpenSeams } from '../gallery/verifySeams';
import { createSectionGeometryCheck } from '../gallery/verifySections';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const chains = legChainsForConfiguration(C.QUAD);
type Body = readonly IMiniatureSurface[];

function box(
  at: FrameVec3,
  size: FrameVec3,
  material = M.Armor,
): IMiniatureSurface {
  const shape = new BoxGeometry(...size).translate(...at).toNonIndexed();
  return {
    group: G.Lower,
    material,
    positions: Float32Array.from(shape.getAttribute('position').array),
    normals: Float32Array.from(shape.getAttribute('normal').array),
    indices: Uint32Array.from(
      { length: shape.getAttribute('position').count },
      (_, i) => i,
    ),
  };
}
const clips = chains.flatMap(({ thigh, shin, foot }, i) =>
  [thigh, shin, foot].map(
    (section, j): ISectionCut => ({
      section,
      mode: Mode.CLIP_AND_CAP,
      group: G.Lower,
      clipBounds: true,
      bounds: {
        lo: [i % 2 ? 0 : -12, i >= 2 ? -25 : 0, 0],
        hi: [i % 2 ? 12 : 0, i >= 2 ? 0 : 25, 30],
      },
      plane: { point: [0, 0, [17, 12, 3][j]], normal: [0, 0, -1] },
    }),
  ),
);
const same = (body: Body, check = createSectionGeometryCheck(body)) =>
  retryStride(body, chains, clips, 0.3, check, (c) => c);

it('moves a shared wall together within the space between feet, never through a sole or a reported visor', () => {
  const body = chains.map((_, i) =>
    box([i % 2 ? 5 : -5, i >= 2 ? -6 : 6, 10], [3, 4, 20]),
  );
  const check = createSectionGeometryCheck(body);
  const open = (c: ISectionCut) =>
    c === clips[0] ? ['cut-open:front-left-thigh@3'] : check(c);
  const moved = same(body, open);
  expect(moved[0].bounds!.lo[1]).not.toBe(0);
  for (const [i, c] of moved.entries()) {
    if (i % 6 >= 3) expect(c).toBe(clips[i]);
    else
      expect((i < 6 ? c.bounds!.lo : c.bounds!.hi)[1]).toBe(
        moved[0].bounds!.lo[1],
      );
  }
  expect(same([...body, box([-4, 0, 1], [3, 3, 2])], open)).toBe(clips);
  expect(
    same(body, (c) =>
      c === clips[2] ? ['cut-visor:front-left-foot'] : open(c),
    ),
  ).toBe(clips);
});

it('keeps a knee retry between the thigh and ankle and rejects an unclosed replacement', () => {
  const body = chains.map((_, i) =>
    box([i % 2 ? 5 : -5, i >= 2 ? -6 : 6, 10], [3, 4, 20]),
  );
  const check = createSectionGeometryCheck(body);
  const issue = ['cut-open:front-right-shin@2'];
  const moved = same(body, (c) => (c === clips[4] ? issue : check(c)));
  expect(moved[4].plane.point[2]).toBe(11);
  expect(
    same(body, (c) => (c.section === clips[4].section ? issue : check(c))),
  ).toBe(clips);
});

it('takes a capped calf tip with its supporting strut while preserving attached armor', () => {
  const legs = chains.map((_, i) =>
    box([i % 2 ? 5 : -5, i >= 2 ? -6 : 6, 10], [3, 4, 20]),
  );
  const tip = box([-8, 6, 11.5], [2, 2, 2]);
  const joined = box([-6.75, 6, 11], [1.5, 1, 1]);
  const body = [...legs, tip, joined];
  const revised = same(body);
  expect(revised[1].plane.point[2]).toBeGreaterThan(12.5);
  expect(revised[1].plane.point[2]).toBeLessThanOrEqual(13);
  const after = segmentBodySurfaces(
    body,
    sectionSubtree(chains[0].shin, C.QUAD),
    revised,
  );
  expect(countOpenSeams(body, after.surfaces, revised.slice(1, 3))).toBe(0);
  expect(
    after.surfaces.every((s) =>
      s.positions.every((v, k) => k % 3 !== 0 || v >= -6.5),
    ),
  ).toBe(true);
  const brace = box([-6.75, 6, 12.3], [1.5, 1, 0.5]);
  expect(same([...body, brace])).toBe(clips);
  // A lower retry can double the size of the loose tip. Its larger
  // height is not evidence for a new attachment.
  const low = [...legs, tip, box([-6.75, 6, 10.6], [1.5, 1, 0.1])];
  const check = createSectionGeometryCheck(low);
  expect(
    same(low, (c) =>
      c.section === chains[0].shin && c.plane.point[2] > 12
        ? ['cut-open:front-left-shin@5']
        : check(c),
    ),
  ).toBe(clips);
  // The first measured lip lies just below the second. Stepping over
  // both must stop before the next solid guard at 12.8.
  const stacked = [...body, box([-8, 6, 12.627], [1, 1, 0.246])];
  const guard = createSectionGeometryCheck(stacked);
  const next = same(stacked, (c) =>
    c.section === chains[0].shin && c.plane.point[2] > 12.8
      ? ['cut-open:front-left-shin@3']
      : guard(c),
  );
  expect(next[1].plane.point[2]).toBeGreaterThan(12.75);
  expect(next[1].plane.point[2]).toBeLessThan(12.8);
});

it('proves both crossing feet, their links and the connected thigh braces before taking either toe', () => {
  const hull = box([0, 0, 23], [10, 17, 9], M.Eye);
  const front = [-1, 1].map((sign) => box([6 * sign, 7, 10], [3, 3, 20]));
  const leg = (s: number, y: number) => [
    box([4 * s, y, 3], [10, 4, 6]),
    box([5 * s, (y - 6) / 2, 13], [2.3, -6 - y, 17]),
    box([4.1 * s, -3.5, 17], [2, 11, 9]),
    box([5.4 * s, -4, 16.8], [2, 10, 7]),
  ];
  const left = leg(-1, -20),
    right = leg(1, -12);
  const body = [hull, ...front, ...left, ...right];
  const fixed = same(body);
  expect(fixed.slice(6).every((c) => c.mode === Mode.REMOVE_SHELLS)).toBe(true);
  for (const [i, root] of [chains[2], chains[3]].entries()) {
    const lost = segmentBodySurfaces(
      body,
      sectionSubtree(root.thigh, C.QUAD),
      fixed,
    );
    expect(surfaceDigest(lost.surfaces)).toBe(
      surfaceDigest([hull, ...front, ...(i ? left : right)]),
    );
  }
  // A separate plate inside a selector must never disappear merely
  // because its centroid lies inside the same box as the real links.
  const stray = box([-8, -11, 7], [1, 1, 1]);
  expect(
    same([...body, stray])
      .slice(6)
      .map((c) => c.mode),
  ).toEqual(clips.slice(6).map((c) => c.mode));
  const secondLink = box([-3, -20, 9], [1, 1, 14]);
  expect(
    same([...body, secondLink])
      .slice(6)
      .map((c) => c.mode),
  ).toEqual(clips.slice(6).map((c) => c.mode));
});

// On this stride the two hind toes overlap laterally. The rear left shoe
// ends at y=-17.96 and the right shoe starts at y=-13.85 on the artist mesh.
function soles(body: Body) {
  const feet = [[], []] as [string[], string[]];
  for (const { positions: p, indices } of body)
    for (const v of indices) {
      const [x, y, z] = p.subarray(3 * v, 3 * v + 3);
      if (z < 3.2 && y < 0) feet[y < -16 ? 0 : 1].push([x, y, z].join());
    }
  return feet.map((points) => points.sort());
}

function checkDamage(body: Body, cuts: ISectionCut[], crossed: boolean) {
  const check = createSectionGeometryCheck(body);
  const original = crossed ? soles(body) : [];
  for (const [i, leg] of chains.entries()) {
    const pieces = [leg.thigh, leg.shin, leg.foot].map(
      (id) => cuts.find((c) => c.section === id)!,
    );
    expect(pieces.flatMap(check)).toEqual([]);
    let previous = Infinity;
    for (const cut of pieces) {
      const omitted = sectionSubtree(cut.section, C.QUAD);
      const result = segmentBodySurfaces(body, omitted, cuts);
      const selected = cuts.filter((c) => omitted.includes(c.section));
      expect(countOpenSeams(body, result.surfaces, selected)).toBe(0);
      expect(result.removedTriangles).toBeGreaterThan(0);
      expect(result.removedTriangles).toBeLessThan(previous);
      previous = result.removedTriangles;
      if (!crossed || i < 2) continue;
      expect(cut.mode).toBe(Mode.REMOVE_SHELLS);
      expect(result.capTriangles).toBe(0);
      expect(original[i - 2].length).toBeGreaterThan(0);
      const retained = soles(result.surfaces);
      expect(retained[i - 2]).toEqual([]);
      expect(retained[3 - i]).toEqual(original[3 - i]);
    }
  }
}

for (const [ref, model] of [
  ['thunder-fox-tft-a9', 'thunder-fox-tft-c3'],
  ['balius-prime', 'balius-u'],
  ['rhino-unknown', 'rhino-standard'],
] as const) {
  itWithModels(
    'keeps every leg chain closed and distinct on both artist meshes of ' +
      model,
    async () => {
      const {
        jobs: [job],
        recipes,
        directory,
      } = readGalleryJobs([ref]);
      const rosters = new Map<string, IGalleryRoster>();
      for (const id of job.body.variantIds)
        rosters.set(id, await readGalleryRoster(id, C.QUAD));
      const print = selectGalleryPrint(job, recipes, rosters, directory);
      expect(print.asset.id).toBe(model);
      for (const {
        strip: { surfaces: body },
      } of [print.studio, print.board]) {
        const original = surfaceDigest(body);
        const legIds = chains.flatMap(({ thigh, shin, foot }) => [
          thigh,
          shin,
          foot,
        ]);
        const seed = fitGalleryCuts(body, print.geometry).filter((c) =>
          legIds.includes(c.section),
        );
        const result = refineGalleryCuts(body, print.geometry, seed);
        checkDamage(body, result, model === 'thunder-fox-tft-c3');
        expect(surfaceDigest(body)).toBe(original);
      }
    },
    180000,
  );
}
