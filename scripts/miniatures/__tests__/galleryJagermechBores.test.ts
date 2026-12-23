/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { assembleCustomMount } from '@/components/gameplay/miniatureAssets/assembleCustomMount';
import { LEVELS } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { sectionSubtree } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import { readGalleryJobs } from '../gallery/inputs';
import { prepareBody } from '../gallery/prepare';
import { readGalleryRoster, type IGalleryRoster } from '../gallery/rosters';
import { selectGalleryPrint } from '../gallery/selection';

/** The mech's tonnage sets every gun's size. */
const TONNAGE = 65;

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

// The JagerMech print carries a large and a small barrel on each arm. The
// JM6-H puts its heavier LB 2-X autocannon in the large one, and its large
// laser in the small one.
const ids = ['jagermech-jm6-s', 'jagermech-jm6-dd', 'jagermech-jm6-h'] as const;
async function read() {
  const {
    jobs: [job],
    recipes,
    directory,
  } = readGalleryJobs([], [...ids]);
  const rosters = new Map<string, IGalleryRoster>();
  for (const id of ids) rosters.set(id, await readGalleryRoster(id, C.BIPED));
  const print = selectGalleryPrint(job, recipes, rosters, directory);
  const result = await prepareBody(job, recipes, directory, false);
  return { rosters, print, result };
}
let cached: ReturnType<typeof read> | undefined;
const load = () => (cached ??= read());

const expected: Record<(typeof ids)[number], readonly [string, string]> = {
  'jagermech-jm6-s': ['ac-5', 'ac-2'],
  'jagermech-jm6-dd': ['ultra-ac-5', 'ac-2'],
  'jagermech-jm6-h': ['lb-2-x-ac', 'large-laser'],
};

for (const level of LEVELS) {
  itWithModels(
    'puts the heavier weapon in the larger arm bore on ' + level,
    async () => {
      const { rosters, print, result } = await load();
      const { record } = result;
      expect(record.modelId).toBe('jagermech-rangefinder');
      const table = record.levels[level].table;
      for (const arm of [L.LEFT_ARM, L.RIGHT_ARM]) {
        const bores = table.hardpoints
          .filter((s) => s.location === arm && s.barrelFit)
          .map((s) => ({
            id: s.id,
            width: s.barrelFit!.width * s.anchor.rest.scale,
          }))
          .sort((a, b) => b.width - a.width);
        expect(bores).toHaveLength(2);
        // The measured AC/5 bore is more than twice the AC/2 bore.
        expect(bores[0].width).toBeGreaterThan(2 * bores[1].width);
        const prefix = 'mount:' + arm + ':';
        for (const id of ids) {
          const { placements } = assembleCustomMount({
            tonnage: TONNAGE,
            assetId: record.modelId,
            level,
            bodySurfaces: print[level].strip.surfaces,
            table,
            loadout: rosters.get(id)!.loadout,
          });
          const on = (seat: string) =>
            placements
              .filter((p) => p.hardpointId === seat)
              .map((p) => p.instanceId);
          expect([on(bores[0].id), on(bores[1].id)]).toEqual(
            expected[id].map((key) => [prefix + key + ':0']),
          );
        }
      }
      // The swap must not change which weapons leave with each arm.
      const h = rosters.get('jagermech-jm6-h')!.loadout;
      const input = {
        tonnage: TONNAGE,
        assetId: record.modelId,
        level,
        bodySurfaces: print[level].strip.surfaces,
        table,
        loadout: h,
      };
      const whole = assembleCustomMount(input).placements;
      for (const [arm, section] of [
        [
          L.LEFT_ARM,
          sectionSubtree(
            table.hardpoints.find((s) => s.id === 'la-front')!.section,
            record.configuration,
          ),
        ],
        [
          L.RIGHT_ARM,
          sectionSubtree(
            table.hardpoints.find((s) => s.id === 'ra-front')!.section,
            record.configuration,
          ),
        ],
      ] as const) {
        const kept = assembleCustomMount({
          ...input,
          omittedSections: section,
        }).placements.map((p) => p.instanceId);
        expect(kept).toEqual(
          whole
            .filter((p) => !p.instanceId.startsWith('mount:' + arm + ':'))
            .map((p) => p.instanceId),
        );
      }
    },
    180_000,
  );
}
