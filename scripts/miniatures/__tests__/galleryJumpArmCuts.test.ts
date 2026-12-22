/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import { pointKey } from '@/components/gameplay/miniatureHierarchy/bodySegmentationClip';
import {
  SectionId as S,
  sectionSubtree,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import { fitGalleryCuts, refineGalleryCuts } from '../gallery/cuts';
import { clearArmShards } from '../gallery/cutsShard';
import { jumpArmCuts } from '../gallery/jumpArmCuts';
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
    'releases the OTT-7J right upper arm at the shoulder without severing the mast on ' +
      level,
    async () => {
      const print = await (source ??= read());
      const raw = print[level].strip.surfaces;
      const seed = fitGalleryCuts(raw, print.geometry);
      const { surfaces: body, cuts: base } = repairLegs(
        raw,
        refineGalleryCuts(raw, print.geometry, seed),
        C.BIPED,
      )!;
      const cuts = clearArmShards(body, base, C.BIPED, print[level].paired);
      const digest = surfaceDigest(body);
      expect(jumpArmCuts('other', body, cuts)).toBe(cuts);
      const plan = jumpArmCuts(modelId, body, cuts);
      const unrelated = (cut: (typeof cuts)[number]) =>
        cut.section !== S.RIGHT_UPPER_ARM;
      expect(plan.filter(unrelated)).toEqual(cuts.filter(unrelated));
      const cut = plan.find((c) => c.section === S.RIGHT_UPPER_ARM)!;
      expect(createSectionGeometryCheck(body)(cut)).toEqual([]);
      const bicep = vertices(
        body,
        (x, y, z) =>
          x > 7.5 && x < 10.95 && y > 4.3 && y < 8 && z > 32.6 && z < 37.8,
      );
      const fist = vertices(body, (x, y, z) => x > 16 && y > 11.2 && z < 31);
      const mast = vertices(body, (x, _y, z) => x > 2 && z > 43);
      const grille = vertices(
        body,
        (x, y, z) => x > 3.5 && y < 6.1 && z > 39.5 && z < 42.8,
      );
      const fixed = vertices(body, (x, _y, z) => x < 0 || z < 28);
      for (const section of [
        S.RIGHT_UPPER_ARM,
        S.RIGHT_FOREARM,
        S.RIGHT_HAND,
        S.RIGHT_TORSO,
      ]) {
        const gone = sectionSubtree(section, C.BIPED);
        const selected = plan.filter((c) => gone.includes(c.section));
        const after = segmentBodySurfaces(body, gone, selected).surfaces;
        const rest = new Set(vertices(after, () => true));
        const retained = (points: string[], keep: boolean) =>
          expect(points.filter((k) => rest.has(k))).toHaveLength(
            keep ? points.length : 0,
          );
        retained(bicep, !gone.includes(S.RIGHT_UPPER_ARM));
        retained(fist, false);
        retained(mast, section !== S.RIGHT_TORSO);
        retained(grille, section !== S.RIGHT_TORSO);
        retained(fixed, true);
        expect(countOpenSeams(body, after, selected)).toBe(0);
        expect(stripMesh(after, G.Lower).shells).toHaveLength(1);
      }
      expect(surfaceDigest(body)).toBe(digest);
    },
    90000,
  );
