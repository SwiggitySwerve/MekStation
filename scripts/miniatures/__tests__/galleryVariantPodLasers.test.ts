/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { assembleCustomMount } from '@/components/gameplay/miniatureAssets/assembleCustomMount';
import { seatHardware } from '@/components/gameplay/miniatureAssets/seatHardware';
import {
  groupBounds,
  surfaceDigest,
} from '@/components/gameplay/miniatureAssets/surfaces';
import {
  LEVELS,
  MountLevel,
  transformByFrame,
} from '@/components/gameplay/miniatureAssets/weaponGeometry';
import {
  applyFrame,
  invertFrame,
  type IFrame,
} from '@/components/gameplay/miniatureHierarchy/frames';
import { HEEL_INSET } from '@/components/gameplay/miniatureHierarchy/hardpoints';
import {
  SectionId as S,
  sectionSubtree,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import { dervishHipArmour } from '../gallery/dervishHipArmour';
import { readGalleryJobs } from '../gallery/inputs';
import { prepareBody } from '../gallery/prepare';
import { verifyGalleryResult } from '../gallery/results';
import { readGalleryRoster, type IGalleryRoster } from '../gallery/rosters';
import { selectGalleryPrint } from '../gallery/selection';
import {
  fitVariantPodLasers,
  podLaserHardware,
} from '../gallery/variantPodLasers';
import { crosses, meshTree } from '../mounts/checks';

/** The mech's tonnage sets every gun's size. */
const TONNAGE = 55;
const SIZING = { tonnage: TONNAGE };

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);
const donor = 'dervish-dv-6m',
  target = 'dervish-dv-9d';
async function read() {
  const {
    jobs: [job],
    recipes,
    directory,
  } = readGalleryJobs([], [donor, target]);
  const rosters = new Map<string, IGalleryRoster>();
  for (const id of job.body.variantIds)
    rosters.set(id, await readGalleryRoster(id, C.BIPED));
  const print = selectGalleryPrint(job, recipes, rosters, directory);
  const result = await prepareBody(job, recipes, directory, false);
  verifyGalleryResult(job, result, false);
  const record: typeof result.record = JSON.parse(
    JSON.stringify(result.record),
  );
  return { job, result, record, print, loadout: rosters.get(target)!.loadout };
}
let cached: ReturnType<typeof read> | undefined;
const load = () => (cached ??= read());
/** The body the candidate was measured on: the strip with the hip armour on
 * the legs. */
function measured(
  { record, print }: Awaited<ReturnType<typeof read>>,
  level: (typeof LEVELS)[number],
) {
  const { table, surfaceHash } = record.levels[level];
  const body = dervishHipArmour(
    donor,
    level,
    print[level].strip.surfaces,
    table.sectionCuts!,
  );
  expect(surfaceDigest(body)).toBe(surfaceHash);
  return body;
}

for (const level of LEVELS) {
  itWithModels(
    'matches the DV-9D inner optic to the outer laser at both live pod faces on ' +
      level,
    async () => {
      const loaded = await load();
      const { record, loadout } = loaded;
      expect(
        record.variants.filter((v) => v.podLasers).map((v) => v.stockId),
      ).toEqual([target]);
      const variant = record.variants.find((v) => v.stockId === target)!;
      const { table } = record.levels[level],
        bodySurfaces = measured(loaded, level);
      const input = {
        tonnage: TONNAGE,
        level,
        bodySurfaces,
        table,
        loadout,
        assetId: donor,
      };
      const current = assembleCustomMount(input);
      const hardware = podLaserHardware(record, variant, level)!;
      const proposed = assembleCustomMount(input, hardware);
      expect(
        podLaserHardware(
          record,
          record.variants.find((v) => v.stockId === donor)!,
          level,
        ),
      ).toBeUndefined();
      expect(record.approved).toBe(false);
      expect(proposed.placements).toHaveLength(8);
      expect(proposed.placements).toEqual(current.placements);
      expect(surfaceDigest(proposed.surfaces)).toBe(
        variant.podLasers![level].stockHash,
      );
      expect(surfaceDigest(proposed.surfaces)).not.toBe(
        surfaceDigest(current.surfaces),
      );
      const hull = meshTree(bodySurfaces.filter((s) => s.group === 'upper'));
      for (const location of [L.LEFT_ARM, L.RIGHT_ARM]) {
        const seats = table.hardpoints.filter((s) => s.location === location);
        const pod = seats.find((s) => s.podFace)!,
          outer = seats.find((s) => s.barrelFit)!;
        const {
          weapons: [inner],
          supports,
          slotFrames,
        } = hardware(pod, ['laser.er.s2'], level, SIZING);
        const {
          weapons: [other],
        } = seatHardware(outer, ['laser.er.s2'], level, SIZING);
        const [slot] = slotFrames!;
        expect(slot.forward).toEqual(outer.anchor.rest.forward);
        expect(slot.up).toEqual(outer.anchor.rest.up);
        expect(slot.forward[2]).toBeCloseTo(-0.15815, 4);
        expect(slot.forward[0]).toBeCloseTo(
          location === L.LEFT_ARM ? -0.08833 : 0.08833,
          4,
        );
        const [a, b] = pod.podFace!.profile!.wells!;
        const center = applyFrame(pod.anchor.rest, [
          (a.x + b.x) / 2,
          pod.podFace!.front,
          (a.z + b.z) / 2,
        ]);
        const contact = applyFrame(slot, [0, HEEL_INSET, 0]);
        for (const [index, v] of center.entries())
          expect(contact[index]).toBeCloseTo(v, 5);
        const bounds = (mesh: typeof inner, frame: IFrame) =>
          groupBounds(
            transformByFrame(
              mesh,
              invertFrame({
                ...frame,
                scale: 1,
                origin: applyFrame(frame, [0, HEEL_INSET, 0]),
              }),
            ),
            pod.group,
          );
        const first = bounds(inner, slot),
          second = bounds(other, outer.anchor.rest);
        for (const end of ['lo', 'hi'] as const)
          for (const [index, value] of first[end].entries())
            expect(value).toBeCloseTo(second[end][index], 4);
        expect(first.hi[1]).toBeCloseTo(0.528, 2);
        expect(first.hi[0] - first.lo[0]).toBeCloseTo(1.072, 2);
        expect(surfaceDigest(supports)).toBe(
          surfaceDigest(seatHardware(pod, [], level, SIZING).supports),
        );
        expect(crosses(meshTree(inner), meshTree(supports))).toBe(true);
        expect(crosses(meshTree(supports), hull)).toBe(true);
        expect(crosses(meshTree(other), hull)).toBe(true);
        expect(crosses(meshTree(inner), meshTree(other))).toBe(false);
        expect(crosses(meshTree(inner), hull)).toBe(false);
        for (const otherStyle of ['laser.s2', 'missile.srm.s1.r2'] as const) {
          expect(
            surfaceDigest(
              hardware(pod, [otherStyle], level, SIZING).weapons[0],
            ),
          ).toBe(
            surfaceDigest(
              seatHardware(pod, [otherStyle], level, SIZING).weapons[0],
            ),
          );
        }
      }
      for (const root of [
        S.LEFT_FOREARM,
        S.RIGHT_FOREARM,
        S.LEFT_TORSO,
        S.RIGHT_TORSO,
      ]) {
        const omittedSections = sectionSubtree(root, table.configuration);
        const lost = assembleCustomMount(
          { ...input, omittedSections },
          hardware,
        );
        expect(lost.placements).toEqual(
          proposed.placements.filter(
            (p) => !omittedSections.includes(p.section),
          ),
        );
      }
    },
    120_000,
  );
}

itWithModels(
  'refuses a changed carrier, a different loadout, a moved plate or a forged slot',
  async () => {
    const loaded = await load();
    const { job, result, record, print } = loaded;
    const high = measured(loaded, MountLevel.Studio),
      low = measured(loaded, MountLevel.Board);
    const v = record.variants.find((row) => row.stockId === target)!;
    expect(v.podLasers).toBeDefined();
    const item = print.stock.find((s) => s.id === target)!;
    const { levels } = record;
    const fit = (source: typeof print, request: typeof item, tables = levels) =>
      fitVariantPodLasers(job.body, source, request, tables, high, low);
    // The refusals below mean something only if the unchanged request fits.
    expect(fit(print, item)).toBeDefined();
    expect(
      fit({ ...print, asset: { ...print.asset, designId: undefined } }, item),
    ).toBeUndefined();
    expect(fit(print, { ...item, id: donor })).toBeUndefined();
    expect(
      fit(print, {
        ...item,
        status: { ...item.status, weapons: item.status.weapons.slice(1) },
      }),
    ).toBeUndefined();
    const rear = item.status.weapons.map((m, i) =>
      i === 0 ? { ...m, isRearMounted: true } : m,
    );
    expect(
      fit(print, { ...item, status: { ...item.status, weapons: rear } }),
    ).toBeUndefined();
    const board = levels.board;
    const table = board.table;
    const shifted = {
      ...table,
      hardpoints: table.hardpoints.map((s) =>
        s.location === L.LEFT_ARM && s.podFace
          ? {
              ...s,
              anchor: {
                ...s.anchor,
                rest: { ...s.anchor.rest, origin: [0, 0, 0] as const },
              },
            }
          : s,
      ),
    };
    expect(
      fit(print, item, { ...levels, board: { ...board, table: shifted } }),
    ).toBeUndefined();
    const proof = v.podLasers!.board;
    const slots = proof.slots.map((s) => ({
      ...s,
      frame: { ...s.frame, up: [0, 0, 1] as const },
    }));
    const modified = {
      ...v,
      podLasers: { ...v.podLasers!, board: { ...proof, slots } },
    };
    expect(() => podLaserHardware(record, modified, LEVELS[0])).toThrow(
      /pod laser/i,
    );
    const variants = result.record.variants.map((row) =>
      row.stockId === target ? modified : row,
    );
    expect(() =>
      verifyGalleryResult(
        job,
        { ...result, record: { ...result.record, variants } },
        false,
      ),
    ).toThrow(/pod laser/i);
  },
  120_000,
);
