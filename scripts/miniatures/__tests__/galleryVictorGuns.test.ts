/** Victor 9D print with the complete 9B family of loadouts.
 * @spec docs/miniature-weapon-mounts.md#gallery-bodies-connection-points-gun-size-and-length-extra-points-loss-cuts
 */
import type { IMiniatureMount } from '@/components/gameplay/miniatureWorkshop/loadout/types';

import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { assembleCustomMount } from '@/components/gameplay/miniatureAssets/assembleCustomMount';
import { seatHardware } from '@/components/gameplay/miniatureAssets/seatHardware';
import { groupBounds } from '@/components/gameplay/miniatureAssets/surfaces';
import {
  LEVELS,
  MountLevel,
  transformByFrame,
} from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { gunExtents } from '@/components/gameplay/miniatureAssets/weaponSize';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import { invertFrame } from '@/components/gameplay/miniatureHierarchy/frames';
import { HardpointFacing } from '@/components/gameplay/miniatureHierarchy/hardpoints';
import {
  SectionId as S,
  sectionSubtree,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartMaterial } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import { hangingBacks } from '../gallery/gunBacks';
import { readGalleryJobs } from '../gallery/inputs';
import { measureLevel } from '../gallery/measure';
import { prepareBody } from '../gallery/prepare';
import { createGalleryVerifier } from '../gallery/verify';
import { contactPoints, crosses, meshTree } from '../mounts/checks';
import { weaponSizeFailures } from '../weaponSizeCheck';
import {
  exactGalleryPrint,
  galleryPrintFixture,
} from './galleryPrint.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);
jest.setTimeout(240_000);

const reference = 'victor-vtr-9b';
const assetId = 'victor-vtr-9d';
const load = galleryPrintFixture(reference);
async function measure() {
  const { body } = exactGalleryPrint(reference).job;
  const print = await load();
  const { geometry, asset, stockId, stock } = print;
  expect(asset.id).toBe(assetId);
  const input = {
    asset,
    geometry,
    body,
    stockId,
    loadouts: stock.map((s) => s.roster.loadout),
    views: false,
  };
  const studio = await measureLevel(input, MountLevel.Studio, print.studio);
  const board = await measureLevel(
    input,
    MountLevel.Board,
    print.board,
    studio.record.table.hardpoints,
  );
  return { studio, board, stock, tonnage: body.tonnage };
}
let cached: ReturnType<typeof measure> | undefined;
const measured = () => (cached ??= measure());

const sections = [
  [L.HEAD, 1],
  [L.CENTER_TORSO, 2],
  [L.LEFT_LEG, 2],
  [L.RIGHT_LEG, 2],
  [L.LEFT_ARM, 8],
  [L.RIGHT_ARM, 8],
  [L.LEFT_TORSO, 12],
  [L.RIGHT_TORSO, 12],
] as const;
const laser = 'Medium Laser',
  rack = 'SRM 4',
  large = 'LRM 15';
function row(location: L, names: readonly string[]): IMiniatureMount[] {
  return names.map((name, i) => ({
    instanceId: location + '-' + i,
    location,
    name,
    equipmentId: name,
    isRearMounted: false,
  }));
}
const full = sections.flatMap(([location, n]) =>
  row(location, Array(n).fill(laser)),
);

itWithModels(
  'measures the companion and both shins without the 9A or 9A1 in the selection',
  async () => {
    const {
      jobs: [job],
      recipes,
      directory,
    } = readGalleryJobs([], [reference, assetId]);
    const { record } = await prepareBody(job, recipes, directory, false);
    expect(record.modelId).toBe(assetId);
    expect(record.checks.geometry).toBe(true);
    for (const level of LEVELS) {
      const points = record.levels[level].table.hardpoints;
      expect(points.find((s) => s.id === 'lt-front-2')?.moved).toBeDefined();
      expect(points.find((s) => s.id === 'rl-front')?.moved).toBeDefined();
    }
  },
);

for (const level of LEVELS) {
  itWithModels(
    'seats all 90 stock guns across 19 Victors on ' + level,
    async () => {
      const { stock, tonnage, [level]: found } = await measured();
      const { table } = found.record;
      // The four welded wells register to their original plane (see
      // galleryWeldedSocket). All other forward points aim within 5°.
      for (const seat of table.hardpoints) {
        if (seat.facing !== HardpointFacing.FRONT) continue;
        const [x, y] = seat.anchor.rest.forward;
        const yaw = (Math.atan2(x, y) * 180) / Math.PI;
        if (seat.id === 'lt-front') {
          expect(seat.podFace?.profile?.wells).toHaveLength(4);
          expect(yaw).toBeCloseTo(-11.031, 1);
        } else expect(Math.abs(yaw)).toBeLessThanOrEqual(5);
      }
      expect(stock).toHaveLength(19);
      expect(found.stockIssues).toEqual(stock.map(() => []));
      expect(found.stockBacks).toEqual(stock.map(() => []));
      expect(found.record.registrationIssues).toEqual([]);
      expect(
        createGalleryVerifier(
          found.surfaces,
          table,
          level,
          tonnage,
        ).checkSections(),
      ).toEqual([]);
      let total = 0;
      for (const {
        id: variant,
        roster: { loadout },
      } of stock) {
        const { placements, leftOff } = assembleCustomMount({
          assetId,
          bodySurfaces: [],
          table,
          level,
          tonnage,
          loadout,
        });
        expect(leftOff).toEqual([]);
        total += placements.length;
        expect(new Set(placements.map((p) => p.hardpointId)).size).toBe(
          placements.length,
        );
        if (level === MountLevel.Studio)
          expect(
            weaponSizeFailures({ variant, table, tonnage, loadout }),
          ).toEqual([]);
      }
      expect(total).toBe(90);
    },
  );

  itWithModels(
    'supports all 47 forward lasers on their own armor on ' + level,
    async () => {
      const { stock, tonnage, [level]: found } = await measured();
      const { table } = found.record;
      const body = found.surfaces;
      const verifier = createGalleryVerifier(body, table, level, tonnage);
      expect(verifier.checkLoadout(full)).toEqual([]);
      const without = (...roots: S[]) =>
        segmentBodySurfaces(
          body,
          roots.flatMap((root) => sectionSubtree(root, table.configuration)),
          table.sectionCuts,
        ).surfaces;
      const torso = meshTree(
        without(S.LEFT_UPPER_ARM, S.RIGHT_UPPER_ARM, S.HEAD),
      );
      const visor = meshTree(
        body.filter((s) => s.material === MechPartMaterial.Eye),
      );
      const size = gunExtents('laser.s2', level, { tonnage });
      const options = { assetId, bodySurfaces: [], table, level, tonnage };
      const { placements } = assembleCustomMount(
        { ...options, loadout: full },
        (seat, styles, at, sizing) => {
          const hardware = seatHardware(seat, styles, at, sizing);
          const gun = hardware.weapons[0];
          expect(styles).toEqual(['laser.s2']);
          const { lo, hi } = groupBounds(
            transformByFrame(
              gun,
              invertFrame({ ...seat.anchor.rest, scale: 1 }),
            ),
            seat.group,
          );
          expect(hi[0] - lo[0]).toBeCloseTo(size.width, 3);
          expect(hi[2] - lo[2]).toBeCloseTo(size.height, 3);
          if (seat.extraPoint)
            expect(hi[1] - lo[1]).toBeCloseTo(size.length, 3);
          if (seat.location === L.HEAD)
            expect(meshTree(gun).box.max.z).toBeLessThan(visor.box.min.z);
          if (seat.location === L.LEFT_TORSO || seat.location === L.RIGHT_TORSO)
            expect([
              seat.id,
              crosses(meshTree([...gun, ...hardware.supports]), torso),
            ]).toEqual([seat.id, true]);
          return hardware;
        },
      );
      expect(new Set(placements.map((p) => p.hardpointId)).size).toBe(47);
      // Remove the hand and feet first. A forearm or shin gun has to meet
      // armor before its own cut and lose that contact when the section goes.
      const limbs = meshTree(without(S.LEFT_HAND, S.LEFT_FOOT, S.RIGHT_FOOT));
      const gone = new Map(
        [S.LEFT_FOREARM, S.RIGHT_FOREARM, S.LEFT_SHIN, S.RIGHT_SHIN].map(
          (section) => [section, meshTree(without(section))],
        ),
      );
      const banks = [
        full,
        ...[rack, large].map((name) =>
          sections.flatMap(([location, count]) =>
            count < 8
              ? []
              : row(
                  location,
                  count === 8 && name === large
                    ? [large, large, 'LRM 10']
                    : Array(4).fill(name),
                ),
          ),
        ),
      ];
      for (const loadout of [...banks, ...stock.map((s) => s.roster.loadout)]) {
        assembleCustomMount(
          { ...options, loadout },
          (seat, styles, at, sizing) => {
            const hardware = seatHardware(seat, styles, at, sizing);
            const cut = gone.get(seat.section);
            if (styles.length) {
              // A single point of contact can leave a bracket balanced on an edge.
              // Look for three non-collinear intersections on its own armor.
              for (const support of hardware.supports) {
                const contacts = contactPoints(
                  meshTree([support]),
                  cut ? limbs : torso,
                );
                const first = contacts[0];
                const far = contacts.reduce(
                  (a, b) =>
                    a.distanceToSquared(first) > b.distanceToSquared(first)
                      ? a
                      : b,
                  first,
                );
                const area =
                  far &&
                  contacts.some(
                    (p) =>
                      p
                        .clone()
                        .sub(first)
                        .cross(far.clone().sub(first))
                        .length() > 0.05,
                  );
                expect([seat.id, area]).toEqual([seat.id, true]);
              }
            }
            if (cut && styles.length) {
              const part = meshTree([
                ...hardware.weapons.flat(),
                ...hardware.supports,
              ]);
              expect([
                seat.id,
                crosses(part, limbs),
                crosses(part, cut),
              ]).toEqual([seat.id, true, false]);
            }
            return hardware;
          },
        );
      }
      for (const bank of banks) expect(verifier.checkLoadout(bank)).toEqual([]);
      expect(
        hangingBacks(table, banks, { body, level, tonnage }).flat(),
      ).toEqual([]);
    },
  );

  itWithModels(
    'clears ordinary guns and mixed launcher banks on ' + level,
    async () => {
      const { tonnage, [level]: found } = await measured();
      const verifier = createGalleryVerifier(
        found.surfaces,
        found.record.table,
        level,
        tonnage,
      );
      for (const [location, count] of sections) {
        const check = (names: string[]) =>
          expect([
            location,
            names,
            verifier.checkLoadout(row(location, names)),
          ]).toEqual([location, names, []]);
        for (const [gun, slots] of [
          [laser, 1],
          ['Machine Gun', 1],
          ['SRM 2', 1],
          [rack, 1],
          ['LRM 5', 1],
          ['SRM 6', 2],
          ['LRM 10', 2],
          ['Large Laser', 2],
          [large, 3],
          ['PPC', 3],
          ['AC/5', 4],
        ] as const) {
          for (let n = 1; n <= Math.min(4, Math.floor(count / slots)); n++)
            check(Array(n).fill(gun));
        }
        if (count >= 2) {
          const mixed = [laser, rack, 'Machine Gun'].slice(0, count);
          check(mixed);
          check(mixed.reverse());
        }
        if (count < 8) continue;
        for (const third of ['SRM 2', rack, 'SRM 6', 'LRM 5', 'LRM 10']) {
          for (let i = 0; i < 3; i++) {
            const names = [large, large];
            names.splice(i, 0, third);
            check(names);
          }
        }
        for (const names of [
          ['LRM 10', 'Large Laser', 'SRM 2', 'LRM 5'],
          ['AC/5', 'PPC', laser],
          [large, laser, rack, 'LRM 10'],
        ]) {
          check(names);
          check([...names].reverse());
        }
        for (let mask = 0; mask < 16; mask++)
          check([0, 1, 2, 3].map((i) => (mask & (1 << i) ? rack : laser)));
      }
    },
  );
}
