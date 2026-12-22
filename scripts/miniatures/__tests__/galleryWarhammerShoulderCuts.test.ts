/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import { LEVELS } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import {
  sectionSubtree,
  SectionId as S,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import { readGalleryJobs } from '../gallery/inputs';
import { prepareBody } from '../gallery/prepare';
import { readGalleryRoster } from '../gallery/rosters';
import { selectGalleryPrint } from '../gallery/selection';
import { countOpenSeams } from '../gallery/verifySeams';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const id = 'warhammer-whm-6r';
async function read() {
  const {
    jobs: [job],
    recipes,
    directory,
  } = readGalleryJobs([], [id]);
  const roster = await readGalleryRoster(id, C.BIPED);
  const print = selectGalleryPrint(
    job,
    recipes,
    new Map([[id, roster]]),
    directory,
  );
  const { record } = await prepareBody(job, recipes, directory, false);
  return { print, record };
}
let pending: ReturnType<typeof read> | undefined;

/** Highest upper-group vertex between the head box and the side wall. */
function shoulder(mesh: readonly IMiniatureSurface[], a: number, b: number) {
  let top = -Infinity;
  for (const s of mesh)
    if (s.group === G.Upper)
      for (let i = 0; i < s.positions.length; i += 3) {
        const x = s.positions[i];
        if (x > a && x < b) top = Math.max(top, s.positions[i + 2]);
      }
  return top;
}

// Both shoulders carry a fixture between the head box (X 3.06) and the
// side wall: the searchlight post on the left, the rack base on the right.
// They rise from a shoulder whose top is Z 43.01 at both levels. The
// fixture cut used to stop at Z 43.197, leaving a capped tab 0.2 to 0.3
// high on the shoulder line.
for (const level of LEVELS)
  itWithModels(
    'leaves no fixture tab on the Warhammer shoulders on ' + level,
    async () => {
      const { print, record } = await (pending ??= read());
      expect(record.modelId).toBe('warhammer-primitive');
      const body = print[level].strip.surfaces;
      const info = record.levels[level];
      expect(surfaceDigest(body)).toBe(info.surfaceHash);
      const cuts = info.table.sectionCuts!;
      for (const [section, a, b] of [
        [S.LEFT_TORSO, -8.14, -3.07],
        [S.RIGHT_TORSO, 3.07, 4.85],
      ] as const) {
        expect(shoulder(body, a, b)).toBeGreaterThan(45);
        const lost = sectionSubtree(section, C.BIPED);
        const after = segmentBodySurfaces(body, lost, cuts).surfaces;
        const top = shoulder(after, a, b);
        expect(top).toBeGreaterThan(42.99);
        expect(top).toBeLessThan(43.06);
        expect(
          countOpenSeams(
            body,
            after,
            cuts.filter((c) => lost.includes(c.section)),
          ),
        ).toBe(0);
      }
      // The head and both arms keep their existing cuts.
      for (const section of [S.HEAD, S.LEFT_UPPER_ARM, S.RIGHT_UPPER_ARM]) {
        const lost = sectionSubtree(section, C.BIPED);
        expect(
          shoulder(
            segmentBodySurfaces(body, lost, cuts).surfaces,
            -8.14,
            -3.07,
          ),
        ).toBe(shoulder(body, -8.14, -3.07));
      }
    },
    600000,
  );
