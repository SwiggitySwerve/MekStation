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
  transformByFrame,
} from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { gunExtents } from '@/components/gameplay/miniatureAssets/weaponSize';
import { invertFrame } from '@/components/gameplay/miniatureHierarchy/frames';
import {
  sectionSubtree,
  SectionId as S,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import { readGalleryJobs } from '../gallery/inputs';
import { prepareBody } from '../gallery/prepare';
import { verifyGalleryResult } from '../gallery/results';
import { readGalleryRoster, type IGalleryRoster } from '../gallery/rosters';
import { seatContact } from '../gallery/seats';
import { selectGalleryPrint } from '../gallery/selection';
import { wristPpcTable } from '../gallery/variantWristPpc';
import { expectListedGaps } from './listedGaps.test-support';

/** The mech's tonnage sets every gun's size. */
const TONNAGE = 65;
const SIZING = { tonnage: TONNAGE };

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const target = 'thunderbolt-tdr-10s';
async function read() {
  const ids = [
    'thunderbolt-tdr-5s',
    target,
    'thunderbolt-tdr-17s',
    'thunderbolt-tdr-7s',
  ];
  const {
    jobs: [job],
    recipes,
    directory,
  } = readGalleryJobs([], ids);
  const rosters = new Map<string, IGalleryRoster>();
  for (const id of ids) rosters.set(id, await readGalleryRoster(id, C.BIPED));
  const print = selectGalleryPrint(job, recipes, rosters, directory);
  const result = await prepareBody(job, recipes, directory, false);
  verifyGalleryResult(job, result, false);
  return { job, rosters, print, result };
}
let cached: ReturnType<typeof read> | undefined;
const load = () => (cached ??= read());

for (const level of LEVELS) {
  itWithModels(
    'joins both 10S wrist sockets and clears the fist without moving the 5S guns on ' +
      level,
    async () => {
      const { print, job, result, rosters } = await load();
      const { record } = result;
      expect(record.approved).toBe(false);
      expect(
        record.variants.filter((v) => v.wristPpc).map((v) => v.stockId),
      ).toEqual([target]);
      const variant = record.variants.find((v) => v.stockId === target)!;
      const proof = variant.wristPpc![level];
      // The wrist PPC is fitted although three left torso lasers collide.
      expect(variant.clear).toBe(false);
      expect(variant[level]).toEqual([
        'collision:lt-front[0]/lt-front-2[0]',
        'collision:lt-front[0]/lt-front-3[0]',
        'collision:lt-front-2[0]/lt-front-3[0]',
      ]);
      await expectListedGaps(record);
      const source = record.levels[level].table;
      for (const v of record.variants)
        if (v !== variant) expect(wristPpcTable(record, v, level)).toBe(source);
      const table = wristPpcTable(record, variant, level);
      expect(table.sectionCuts).toBe(source.sectionCuts);
      expect(table.hardpoints.filter((s) => s.location !== L.LEFT_ARM)).toEqual(
        source.hardpoints.filter((s) => s.location !== L.LEFT_ARM),
      );
      expect(table.hardpoints.filter((s) => s.location === L.LEFT_ARM)).toEqual(
        [proof.seat],
      );
      const sleeves = source.hardpoints.filter(
        (s) => s.location === L.LEFT_ARM,
      );
      expect(sleeves).toHaveLength(2);
      const lower = sleeves[0];
      const base = {
        ...lower.anchor.rest,
        origin: seatContact(lower),
        scale: 1,
      };
      const inverse = invertFrame(base);
      const { seat } = proof;
      expect(seat.section).toBe(S.LEFT_FOREARM);
      expect(seat.anchor.rest.forward).toEqual(base.forward);
      expect(seat.anchor.rest.up).toEqual(base.up);
      const gun = seatHardware(seat, ['ppc.er.s2'], level, SIZING).weapons[0];
      const { lo, hi } = groupBounds(
        transformByFrame(gun, inverse),
        seat.group,
      );
      // Measure the rendered 10S in the lower sleeve frame. The gun has its
      // table size and sits on the middle of the joined socket, which grows
      // outwards from the lower sleeve. The board fist starts at x=1.05 and
      // ends at y=3.83.
      const box = gunExtents('ppc.er.s2', level, SIZING);
      const middle =
        (lower.barrelFit!.width * lower.anchor.rest.scale -
          seat.barrelFit!.width * seat.anchor.rest.scale) /
        2;
      expect(hi[0] - lo[0]).toBeCloseTo(box.width, 3);
      expect(hi[2] - lo[2]).toBeCloseTo(box.height, 3);
      expect(hi[0]).toBeCloseTo(middle + box.width / 2, 3);
      expect(hi[0]).toBeLessThan(1.05);
      expect(hi[1]).toBeCloseTo(5.859, 3);
      expect(lo[2]).toBeLessThan(0);
      expect(hi[2]).toBeGreaterThan(2.1);
      const input = {
        tonnage: TONNAGE,
        assetId: record.modelId,
        level,
        bodySurfaces: print[level].strip.surfaces,
        table,
        loadout: rosters.get(target)!.loadout,
      };
      const assembled = assembleCustomMount(input);
      expect(surfaceDigest(assembled.surfaces)).toBe(proof.stockHash);
      expect(assembled.placements.map((p) => p.instanceId)).toEqual(
        variant.weapons.map((w) => w.instanceId),
      );
      for (const section of [
        S.LEFT_HAND,
        S.LEFT_FOREARM,
        S.LEFT_UPPER_ARM,
        S.LEFT_TORSO,
      ]) {
        const omittedSections = sectionSubtree(section, record.configuration);
        const damaged = assembleCustomMount({ ...input, omittedSections });
        expect(damaged.placements.some((p) => p.hardpointId === seat.id)).toBe(
          section === S.LEFT_HAND,
        );
      }
      const changed = { ...proof, seat: { ...seat, anchor: lower.anchor } };
      const variants = record.variants.map((v) =>
        v === variant
          ? { ...v, wristPpc: { ...variant.wristPpc!, [level]: changed } }
          : v,
      );
      expect(() =>
        verifyGalleryResult(
          job,
          { ...result, record: { ...record, variants } },
          false,
        ),
      ).toThrow(/wrist PPC/);
    },
    120_000,
  );
}
