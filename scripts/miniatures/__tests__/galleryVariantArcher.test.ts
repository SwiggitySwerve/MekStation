/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { ISeatHardpoint } from '@/components/gameplay/miniatureHierarchy/hardpoints';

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
  type MountLevel,
} from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { invertFrame } from '@/components/gameplay/miniatureHierarchy/frames';
import {
  SectionId as S,
  sectionSubtree,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import { readGalleryJobs } from '../gallery/inputs';
import { prepareBody } from '../gallery/prepare';
import { verifyGalleryResult } from '../gallery/results';
import { readGalleryRoster, type IGalleryRoster } from '../gallery/rosters';
import { selectGalleryPrint } from '../gallery/selection';
import { archerHardware } from '../gallery/variantArcher';
import { crosses, meshTree } from '../mounts/checks';
import { archerId } from './archerBody.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const ids = ['2r', '2rb', '5s', '6s', '6w'].map(archerId);
async function read() {
  const {
    jobs: [job],
    recipes,
    directory,
  } = readGalleryJobs([], ids);
  const rosters = new Map<string, IGalleryRoster>();
  for (const id of job.body.variantIds)
    rosters.set(id, await readGalleryRoster(id, C.BIPED));
  const print = selectGalleryPrint(job, recipes, rosters, directory);
  const result = await prepareBody(job, recipes, directory, false);
  verifyGalleryResult(job, result, false);
  const record: typeof result.record = JSON.parse(
    JSON.stringify(result.record),
  );
  return { record, rosters, print };
}
let cached: ReturnType<typeof read> | undefined;
const load = () => (cached ??= read());
async function trial(code: string, level: MountLevel) {
  const { record, rosters, print } = await load();
  const stockId = archerId(code);
  const variant = record.variants.find((v) => v.stockId === stockId)!;
  const { table } = record.levels[level];
  const request = {
    referenceId: record.referenceId,
    donorId: record.stockId,
    modelId: record.modelId,
    stockId,
    table,
    level,
    levels: record.levels,
    weapons: variant.weapons,
  };
  const hardware = archerHardware(request) ?? seatHardware;
  const seat = (id: string) => table.hardpoints.find((s) => s.id === id)!;
  const input = {
    assetId: record.modelId,
    level,
    table,
    loadout: rosters.get(stockId)!.loadout,
    bodySurfaces: print[level].strip.surfaces,
  };
  return { request, hardware, seat, input };
}
function local(seat: ISeatHardpoint, mesh: readonly IMiniatureSurface[]) {
  const { lo, hi } = groupBounds(
    transformByFrame(mesh, invertFrame(seat.anchor.rest)),
    seat.group,
  );
  return { lo, hi, width: hi[0] - lo[0], height: hi[2] - lo[2] };
}
for (const level of LEVELS) {
  itWithModels(
    'centers one ARC-2Rb laser on the ARC-2R rear plate without enlarging it on ' +
      level,
    async () => {
      const { hardware, seat } = await trial('2rb', level),
        rear = seat('ct-rear');
      const pair = seatHardware(rear, ['laser.s2', 'laser.s2'], level);
      const single = hardware(rear, ['laser.s2'], level);
      expect(single.weapons).toHaveLength(1);
      const a = local(rear, single.weapons[0]),
        b = local(rear, pair.weapons[0]);
      expect(a.width).toBeCloseTo(b.width, 4);
      expect(a.hi[1]).toBeCloseTo(b.hi[1], 4);
      expect(a.lo[0] + a.hi[0]).toBeCloseTo(0, 4);
      expect(surfaceDigest(single.supports)).toEqual(
        surfaceDigest(pair.supports),
      );
      expect(
        crosses(meshTree(single.weapons[0]), meshTree(single.supports)),
      ).toBe(true);
    },
    120000,
  );
  itWithModels(
    'stacks each ARC-5S Streak above the pulse laser inside its measured sleeve on ' +
      level,
    async () => {
      const { hardware, seat } = await trial('5s', level);
      for (const id of ['la-front', 'ra-front']) {
        const arm = seat(id),
          fit = arm.barrelFit!;
        const styles = ['pulse.s2', 'streak.srm.s1.r2'] as const;
        const { weapons } = hardware(arm, styles, level);
        const [gun, rack] = weapons.map((mesh) => local(arm, mesh));
        expect(rack.lo[2]).toBeGreaterThan(gun.hi[2]);
        expect(gun.lo[2]).toBeGreaterThan(-fit.height / 2);
        expect(rack.hi[2]).toBeLessThan(fit.height / 2);
        expect(gun.hi[1]).toBeCloseTo(fit.front, 4);
        expect(rack.width).toBeGreaterThan(0.75 * fit.width);
        expect(rack.width).toBeLessThan(fit.width);
        expect(gun.width).toBeGreaterThan(0.6 * fit.width);
        const reversed = hardware(arm, [styles[1], styles[0]], level);
        expect(reversed.weapons.map(surfaceDigest)).toEqual(
          weapons.map(surfaceDigest).reverse(),
        );
        expect(crosses(meshTree(weapons[0]), meshTree(weapons[1]))).toBe(false);
      }
    },
    120000,
  );
  itWithModels(
    'uses both halves of each ARC-6W bay with separated racks and matches the chest plate width on ' +
      level,
    async () => {
      const { hardware, seat } = await trial('6w', level);
      const pair = ['rocket.s3.r20', 'rocket.s3.r20'] as const;
      for (const id of ['lt-front', 'rt-front']) {
        const bay = seat(id),
          lower = seat(id + '-2');
        const { weapons } = hardware(bay, pair, level);
        const [high, low] = weapons.map((mesh) => local(bay, mesh)),
          face = bay.podFace!;
        expect(high.lo[2]).toBeGreaterThan(low.hi[2]);
        expect(high.height + low.height).toBeGreaterThan(face.height * 0.98);
        expect(high.hi[1]).toBeCloseTo(face.front, 4);
        expect(low.hi[1]).toBeCloseTo(face.front, 4);
        expect(crosses(meshTree(weapons[0]), meshTree(weapons[1]))).toBe(false);
        const chest = hardware(lower, pair, level);
        const width =
          local(lower, chest.supports).width * lower.anchor.rest.scale;
        expect(width).toBeCloseTo(face.width * bay.anchor.rest.scale, 4);
        expect(
          crosses(meshTree(chest.weapons[0]), meshTree(chest.weapons[1])),
        ).toBe(false);
      }
    },
    120000,
  );
  itWithModels(
    'binds each Archer stock fit to its carrier and leaves the controls and surviving hardware in place on ' +
      level,
    async () => {
      const { record } = await load();
      for (const id of ['2r', '6s'])
        expect(
          archerHardware((await trial(id, level)).request),
        ).toBeUndefined();
      expect(record.approved).toBe(false);
      expect(record.checks).toMatchObject({
        paired: 4,
        requested: 6,
        removals: false,
        geometry: false,
      });
      for (const code of ['2rb', '5s', '6w']) {
        const { input, hardware } = await trial(code, level);
        const result = assembleCustomMount(input, hardware);
        expect(surfaceDigest(result.surfaces)).not.toBe(
          surfaceDigest(assembleCustomMount(input).surfaces),
        );
        expect(result.placements).toEqual(
          assembleCustomMount(input).placements,
        );
        for (const root of [
          S.LEFT_TORSO,
          S.RIGHT_TORSO,
          S.LEFT_FOREARM,
          S.HEAD,
        ]) {
          const omittedSections = sectionSubtree(root, C.BIPED);
          const damaged = assembleCustomMount(
            { ...input, omittedSections },
            hardware,
          );
          expect(damaged.placements).toEqual(
            result.placements.filter(
              (p) => !omittedSections.includes(p.section),
            ),
          );
        }
        for (const control of ['2r', '6s']) {
          const { input: other } = await trial(control, level);
          expect(
            surfaceDigest(assembleCustomMount(other, hardware).surfaces),
          ).toBe(surfaceDigest(assembleCustomMount(other).surfaces));
        }
      }
    },
    120000,
  );
}
itWithModels(
  'requires the exact Archer print, stock roster and measured hardpoints',
  async () => {
    for (const code of ['2rb', '5s', '6w']) {
      const { request, hardware } = await trial(code, LEVELS[0]);
      const { table, weapons, levels } = request;
      expect(hardware).not.toBe(seatHardware);
      for (const invalid of [
        { ...request, referenceId: 'another-reference' },
        { ...request, donorId: 'another-donor' },
        { ...request, modelId: 'another-print' },
        { ...request, table: { ...table, chassisId: 'another-print' } },
        { ...request, stockId: ids[0] },
        { ...request, weapons: weapons.slice(1) },
        { ...request, weapons: [weapons[1], ...weapons.slice(1)] },
        {
          ...request,
          weapons: weapons.map((w, i) =>
            i ? w : { ...w, isRearMounted: !w.isRearMounted },
          ),
        },
        { ...request, table: { ...table, hardpoints: [] } },
        { ...request, levels: undefined },
        {
          ...request,
          levels: {
            ...levels,
            studio: {
              ...levels.studio,
              removals: levels.studio.removals.map((r) =>
                r.axis
                  ? {
                      ...r,
                      axis: {
                        ...r.axis,
                        frame: { ...r.axis.frame, forward: [0, 0, 1] as const },
                      },
                    }
                  : r,
              ),
            },
          },
        },
        {
          ...request,
          levels: {
            ...levels,
            board: {
              ...levels.board,
              removals: levels.board.removals.slice(1),
            },
          },
        },
        {
          ...request,
          levels: {
            ...levels,
            studio: {
              ...levels.studio,
              removals: levels.studio.removals.slice(0, -1),
            },
          },
        },
        {
          ...request,
          levels: {
            ...levels,
            studio: {
              ...levels.studio,
              stockPlacements: levels.studio.stockPlacements.filter(
                (p) => p.hardpointId !== 'ct-rear',
              ),
            },
          },
        },
      ])
        expect(archerHardware(invalid)).toBeUndefined();
    }
  },
  120000,
);
