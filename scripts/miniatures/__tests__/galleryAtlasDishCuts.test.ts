/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import {
  sectionSubtree,
  SectionId as S,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import { atlasDishCuts } from '../gallery/atlasDishCuts';
import { galleryCutPlan } from '../gallery/cuts';
import { readGalleryJobs } from '../gallery/inputs';
import { readGalleryRoster } from '../gallery/rosters';
import { selectGalleryPrint } from '../gallery/selection';
import { countOpenSeams } from '../gallery/verifySeams';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

async function read() {
  const id = 'atlas-as7-d';
  const {
    jobs: [job],
    recipes,
    directory,
  } = readGalleryJobs([], [id]);
  const roster = await readGalleryRoster(id, C.BIPED);
  return selectGalleryPrint(job, recipes, new Map([[id, roster]]), directory);
}
let source: ReturnType<typeof read> | undefined;

// The sensor dish stands beside the head on the mech's right, above both
// shoulders and forward of the collar. Its rim reaches X 6.3 at both levels.
function dish(surfaces: readonly IMiniatureSurface[]) {
  const points = new Set<string>();
  let reach = -Infinity;
  for (const s of surfaces) {
    if (s.group !== G.Upper) continue;
    for (const v of s.indices) {
      const [x, y, z] = [0, 1, 2].map((d) => s.positions[3 * v + d]);
      if (x <= 2 || y <= 2.5 || z <= 47.6) continue;
      points.add([x, y, z].join(','));
      reach = Math.max(reach, x);
    }
  }
  return { points: points.size, reach };
}

for (const level of ['studio', 'board'] as const)
  itWithModels(
    'keeps the whole Atlas sensor dish after right-torso loss on ' + level,
    async () => {
      const print = await (source ??= read());
      const input = print[level];
      const body = input.strip.surfaces;
      const cuts = (input.cutPlan ?? galleryCutPlan(body, print.geometry))
        .refined;
      const before = surfaceDigest(body);
      const model = print.asset.id;
      expect(model).toBe('atlas-r3');
      const plan = atlasDishCuts(model, body, cuts);
      const other = (c: (typeof cuts)[number]) => c.section !== S.RIGHT_TORSO;
      expect(plan.filter(other)).toEqual(cuts.filter(other));
      // The board plane already clears the rim.
      if (level === 'board') expect(plan).toBe(cuts);
      const lost = sectionSubtree(S.RIGHT_TORSO, C.BIPED);
      const remaining = segmentBodySurfaces(body, lost, plan).surfaces;
      const original = dish(body);
      expect(original.reach).toBeGreaterThan(6.2);
      expect(original.reach).toBeLessThan(6.4);
      // A plane through the dish used to leave half a dish with a flat cap.
      expect(dish(remaining)).toEqual(original);
      expect(
        countOpenSeams(
          body,
          remaining,
          plan.filter((c) => lost.includes(c.section)),
        ),
      ).toBe(0);
      expect(atlasDishCuts('other', body, cuts)).toBe(cuts);
      expect(atlasDishCuts(model, body, plan)).toBe(plan);
      const torso = cuts.find((c) => !other(c))!;
      const ambiguous = [...cuts, torso];
      expect(atlasDishCuts(model, body, ambiguous)).toBe(ambiguous);
      expect(surfaceDigest(body)).toBe(before);
    },
    120000,
  );
