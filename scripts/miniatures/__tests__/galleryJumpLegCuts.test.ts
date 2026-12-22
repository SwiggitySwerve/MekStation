/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import { pointKey } from '@/components/gameplay/miniatureHierarchy/bodySegmentationClip';
import {
  legChainsForConfiguration,
  sectionSubtree,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import { fitGalleryCuts, refineGalleryCuts } from '../gallery/cuts';
import { jumpLegCuts } from '../gallery/jumpLegCuts';
import { repairLegs } from '../gallery/repairLegs';
import { readGalleryRoster } from '../gallery/rosters';
import { selectGalleryPrint } from '../gallery/selection';
import { stripMesh } from '../gallery/stripMesh';
import { countOpenSeams } from '../gallery/verifySeams';
import { createSectionGeometryCheck } from '../gallery/verifySections';
import { exactGalleryPrint } from './galleryPrint.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const id = 'ostscout-ott-7j';
const modelId = 'ostscout-mid-jump';
async function read() {
  const { job, recipes, directory } = exactGalleryPrint(id, modelId);
  const roster = await readGalleryRoster(id, C.BIPED);
  return selectGalleryPrint(
    { ...job, body: { ...job.body, variantIds: [id] } },
    recipes,
    new Map([[id, roster]]),
    directory,
  );
}
let source: ReturnType<typeof read> | undefined;

function vertices(
  body: readonly IMiniatureSurface[],
  include: (x: number, y: number, z: number) => boolean,
) {
  const keys = new Set<string>();
  for (const { positions: p, indices } of body)
    for (const i of indices) {
      const x = p[3 * i],
        y = p[3 * i + 1],
        z = p[3 * i + 2];
      if (include(x, y, z)) keys.add(pointKey(x, y, z));
    }
  expect(keys.size).toBeGreaterThan(0);
  return [...keys];
}

for (const level of ['studio', 'board'] as const)
  itWithModels(
    'keeps the jumping OTT-7J plume behind both boots and calves on ' + level,
    async () => {
      const print = await (source ??= read());
      const raw = print[level].strip.surfaces;
      const seed = fitGalleryCuts(raw, print.geometry);
      const { surfaces: body, cuts } = repairLegs(
        raw,
        refineGalleryCuts(raw, print.geometry, seed),
        C.BIPED,
      )!;
      const digest = surfaceDigest(body);
      expect(jumpLegCuts('other', body, cuts)).toBe(cuts);
      const plan = jumpLegCuts(modelId, body, cuts);
      expect(jumpLegCuts(modelId, body, plan)).toBe(plan);
      const chains = legChainsForConfiguration(C.BIPED);
      const adjusted = new Set(
        chains.flatMap(({ shin, foot }) => [shin, foot]),
      );
      expect(plan.filter((c) => !adjusted.has(c.section))).toEqual(
        cuts.filter((c) => !adjusted.has(c.section)),
      );
      const check = createSectionGeometryCheck(body);
      for (const cut of plan)
        if (adjusted.has(cut.section)) expect(check(cut)).toEqual([]);
      // Exposed faces of the three clouds at the back of the two heels
      // and below the right knee. None belongs to a moving limb.
      const cloud = [
        // The outer lightning-blue rim is original paint on the smoke.
        // Cutting this dome flat leaves a dark oval inside that rim.
        ...vertices(
          body,
          (x, y, z) => x > 9.2 && y < -1.2 && z > 7.45 && z < 7.6,
        ),
        ...vertices(
          body,
          (x, y, z) => x > 8.35 && y > 2.5 && z > 3.5 && z < 4.02,
        ),
        ...vertices(
          body,
          (x, y, z) => x > 3.25 && x < 5 && y < 1 && z > 11 && z < 14,
        ),
        ...vertices(body, (x, y, z) => x > 10.8 && y < 1.8 && z > 5 && z < 7.4),
        ...vertices(
          body,
          (x, y, z) => x > 5.73 && x < 6.45 && y < 1.3 && z > 7.6 && z < 10.9,
        ),
        ...vertices(
          body,
          (x, y, z) => x > -1.65 && x < -0.1 && y < 0 && z > 7.8 && z < 9.4,
        ),
      ];
      for (const [i, { thigh, shin, foot }] of chains.entries()) {
        const sign = i ? 1 : -1;
        const fixed = vertices(
          body,
          (x, y, z) => z <= 3.5 || z >= 23 || y < -3 || sign * x < -2.5,
        );
        const bands = [
          [20, 22],
          [14, 16],
          [7, 9],
        ].map(([lo, hi]) =>
          vertices(
            body,
            (x, y, z) => sign * x > 3 && y > 2 && z > lo && z < hi,
          ),
        );
        for (const [index, root] of [thigh, shin, foot].entries()) {
          const gone = sectionSubtree(root, C.BIPED);
          const active = plan.filter((c) => gone.includes(c.section));
          const result = segmentBodySurfaces(body, gone, active);
          const remaining = new Set(vertices(result.surfaces, () => true));
          expect(cloud.filter((key) => !remaining.has(key))).toEqual([]);
          expect(fixed.every((key) => remaining.has(key))).toBe(true);
          for (const [part, band] of bands.entries())
            expect(
              band.every((key) => remaining.has(key) === part < index),
            ).toBe(true);
          expect(countOpenSeams(body, result.surfaces, active)).toBe(0);
          expect(stripMesh(result.surfaces, G.Lower).shells).toHaveLength(1);
        }
      }
      expect(surfaceDigest(body)).toBe(digest);
    },
    90000,
  );
