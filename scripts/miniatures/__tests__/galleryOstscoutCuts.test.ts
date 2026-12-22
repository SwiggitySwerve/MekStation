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
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import { fitGalleryCuts, refineGalleryCuts } from '../gallery/cuts';
import { clearArmShards } from '../gallery/cutsShard';
import { repairLegs } from '../gallery/repairLegs';
import { readGalleryRoster } from '../gallery/rosters';
import { selectGalleryPrint } from '../gallery/selection';
import { stripMesh } from '../gallery/stripMesh';
import { countOpenSeams } from '../gallery/verifySeams';
import { exactGalleryPrint } from './galleryPrint.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const id = 'ostscout-ott-7j';
async function read() {
  const { job, recipes, directory } = exactGalleryPrint(
    id,
    'ostscout-mid-jump',
  );
  const roster = await readGalleryRoster(id, C.BIPED);
  return selectGalleryPrint(
    { ...job, body: { ...job.body, variantIds: [id] } },
    recipes,
    new Map([[id, roster]]),
    directory,
  );
}
let source: ReturnType<typeof read> | undefined;

type Body = readonly IMiniatureSurface[];
function points(
  body: Body,
  include: (x: number, y: number, z: number) => boolean,
) {
  const keys = new Set<string>();
  for (const { positions: p, indices } of body)
    for (const i of indices) {
      const x = p[i * 3],
        y = p[i * 3 + 1],
        z = p[i * 3 + 2];
      if (include(x, y, z)) keys.add(pointKey(x, y, z));
    }
  return keys;
}

for (const level of ['studio', 'board'] as const)
  itWithModels(
    'removes the jumping Ostscout shoulder and full antenna only with the matching torso on ' +
      level,
    async () => {
      const print = await (source ??= read());
      const {
        strip: { surfaces: raw },
        paired,
      } = print[level];
      const seed = fitGalleryCuts(raw, print.geometry);
      const prepared = repairLegs(
        raw,
        refineGalleryCuts(raw, print.geometry, seed),
        C.BIPED,
      )!;
      const body = prepared.surfaces,
        cuts = clearArmShards(body, prepared.cuts, C.BIPED, paired);
      const original = surfaceDigest(body);
      const eye = (surfaces: Body) =>
        surfaceDigest(surfaces.filter((s) => s.material === M.Eye));
      const fixed = points(
        body,
        (x, y, z) => z < 24 || (Math.abs(x) < 1.3 && y > 11 && z < 32),
      );
      const witness = (sign: number) => ({
        antenna: points(body, (x, _y, z) => sign * x > 0 && z > 44),
        grille: points(
          body,
          (x, y, z) =>
            y < 6.1 &&
            z > 41.8 &&
            z < 42.8 &&
            (sign < 0 ? x < -3.55 : x > 0.95),
        ),
        shoulder: points(
          body,
          (x, y, z) => sign * x > 5 && y > 4 && y < 9 && z > 33 && z < 37.4,
        ),
      });
      const check = (
        keys: Set<string>,
        survivors: Set<string>,
        retained: boolean,
      ) => {
        expect(keys.size).toBeGreaterThan(0);
        expect([...keys].filter((k) => survivors.has(k))).toHaveLength(
          retained ? keys.size : 0,
        );
      };
      for (const [side, arm, sign] of [
        [S.RIGHT_TORSO, S.RIGHT_UPPER_ARM, 1],
        [S.LEFT_TORSO, S.LEFT_UPPER_ARM, -1],
      ] as const) {
        const own = witness(sign),
          other = witness(-sign);
        for (const root of [side, arm]) {
          const gone = sectionSubtree(root, C.BIPED);
          const result = segmentBodySurfaces(body, gone, cuts);
          const rest = points(result.surfaces, () => true);
          check(own.antenna, rest, root === arm);
          check(own.grille, rest, root === arm);
          if (root === side) check(own.shoulder, rest, false);
          for (const keys of Object.values(other)) check(keys, rest, true);
          check(fixed, rest, true);
          expect(eye(result.surfaces)).toBe(eye(body));
          expect(stripMesh(result.surfaces, G.Lower).shells).toHaveLength(1);
          expect(
            countOpenSeams(
              body,
              result.surfaces,
              cuts.filter((c) => gone.includes(c.section)),
            ),
          ).toBe(0);
        }
      }
      expect(surfaceDigest(body)).toBe(original);
    },
    90000,
  );
