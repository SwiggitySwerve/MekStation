/**
 * The JM6-S gallery family shares the rangefinder print.
 * @spec docs/miniature-weapon-mounts.md
 */
import type { IMiniatureMount } from '@/components/gameplay/miniatureWorkshop/loadout/types';

import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { assembleCustomMount } from '@/components/gameplay/miniatureAssets/assembleCustomMount';
import { seatHardware } from '@/components/gameplay/miniatureAssets/seatHardware';
import { groupBounds } from '@/components/gameplay/miniatureAssets/surfaces';
import {
  LEVELS,
  MountLevel,
} from '@/components/gameplay/miniatureAssets/weaponGeometry';
import {
  inBounds,
  signedDist,
} from '@/components/gameplay/miniatureHierarchy/bodySegmentationClip';
import { planeFrame } from '@/components/gameplay/miniatureHierarchy/planarClip';
import {
  SectionId as S,
  sectionSubtree,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import {
  isArmLocation,
  isLegLocation,
} from '@/types/construction/mechConfigHelpers';

import { hangingBacks } from '../gallery/gunBacks';
import { measureLevel } from '../gallery/measure';
import { createGalleryVerifier } from '../gallery/verify';
import { segmentBodySurfaces } from '../meshMemory';
import { contactPoints, crosses, meshTree } from '../mounts/checks';
import { weaponSizeFailures } from '../weaponSizeCheck';
import {
  exactGalleryPrint,
  galleryPrintFixture,
} from './galleryPrint.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const reference = 'jagermech-jm6-s';
const load = galleryPrintFixture(reference);
async function measure() {
  const { body } = exactGalleryPrint(reference).job;
  const { geometry, asset, stockId, stock, studio, board } = await load();
  const loadouts = stock.map(({ roster }) => roster.loadout);
  const input = { asset, geometry, body, stockId, loadouts, views: false };
  const high = await measureLevel(input, MountLevel.Studio, studio);
  const low = await measureLevel(
    input,
    MountLevel.Board,
    board,
    high.record.table.hardpoints,
  );
  return { stock, tonnage: body.tonnage, studio: high, board: low };
}
let pending: ReturnType<typeof measure> | undefined;
const measured = () => (pending ??= measure());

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
const laser = 'Medium Laser';
function row(location: L, names: readonly string[]): IMiniatureMount[] {
  return names.map((name, index) => ({
    instanceId: `${location}-${index}`,
    equipmentId: name,
    name,
    location,
    isRearMounted: false,
  }));
}
const full = sections.flatMap(([loc, count]) =>
  row(loc, Array(count).fill(laser)),
);

itWithModels(
  'supports all 48 stock guns and keeps the table sizes on both meshes',
  async () => {
    const { stock, tonnage, studio, board } = await measured();
    expect(stock).toHaveLength(8);
    expect(stock.flatMap(({ status }) => status.weapons)).toHaveLength(48);
    expect(tonnage).toBe(65);
    for (const found of [studio, board]) {
      expect(found.record.table.chassisId).toBe('jagermech-rangefinder');
      expect(found.record.issues).toEqual([]);
      expect(found.record.registrationIssues).toEqual([]);
      expect(found.stockIssues.flat()).toEqual([]);
      expect(found.stockBacks.flat()).toEqual([]);
    }
    const cases = stock.map(({ id, roster }) => ({
      variant: id,
      loadout: roster.loadout,
    }));
    for (const design of [...cases, { variant: 'custom', loadout: full }])
      expect(
        weaponSizeFailures({
          ...design,
          tonnage,
          table: studio.record.table,
          boardTable: board.record.table,
        }),
      ).toEqual([]);
  },
  240_000,
);

for (const level of LEVELS) {
  itWithModels(
    'seats 47 separate lasers on their own armor on ' + level,
    async () => {
      const {
        tonnage,
        [level]: {
          surfaces,
          record: { table, customLoadout },
        },
      } = await measured();
      const verifier = createGalleryVerifier(surfaces, table, level, tonnage);
      expect(verifier.checkSections()).toEqual([]);
      expect(verifier.checkLoadout(customLoadout)).toEqual([]);
      expect(verifier.checkLoadout(full)).toEqual([]);
      const options = {
        assetId: table.chassisId,
        level,
        table,
        tonnage,
        bodySurfaces: [],
      };
      const armor = {
        upper: meshTree(surfaces.filter((s) => s.group === G.Upper)),
        lower: meshTree(surfaces.filter((s) => s.group === G.Lower)),
      };
      const glass = meshTree(surfaces.filter((s) => s.material === M.Eye));
      // Test the actual hardware contacts against the limb's cut. The foot
      // and shin travel together on leg loss but have separate damage cuts.
      const { placements } = assembleCustomMount(
        { ...options, loadout: full },
        (seat, styles, at, size) => {
          const built = seatHardware(seat, styles, at, size);
          const part = meshTree([...built.supports, ...built.weapons.flat()]);
          expect([seat.id, crosses(part, glass)]).toEqual([seat.id, false]);
          if (isArmLocation(seat.location) || isLegLocation(seat.location)) {
            const sections = sectionSubtree(seat.section, table.configuration);
            const cuts = table.sectionCuts!.filter((c) =>
              sections.includes(c.section),
            );
            const touches = contactPoints(part, armor[seat.group]).some(
              ({ x, y, z }) => {
                const on = cuts.filter(
                  ({ plane, bounds }) =>
                    (!bounds || inBounds(x, y, z, bounds)) &&
                    signedDist(x, y, z, planeFrame(plane.point, plane.normal)) >
                      0,
                );
                return on.length === 1 && on[0].section === seat.section;
              },
            );
            expect([seat.id, touches]).toEqual([seat.id, true]);
          }
          return built;
        },
      );
      expect(new Set(placements.map((p) => p.hardpointId)).size).toBe(47);
      const visor = groupBounds(
        surfaces.filter((s) => s.material === M.Eye),
        G.Upper,
      );
      expect(visor.has).toBe(true);
      for (const name of [laser, 'SRM 4']) {
        const head = assembleCustomMount({
          ...options,
          loadout: row(L.HEAD, [name]),
        });
        expect(groupBounds(head.surfaces, G.Upper).hi[2]).toBeLessThan(
          visor.lo[2],
        );
      }
      const omitted = [S.LEFT_UPPER_ARM, S.RIGHT_UPPER_ARM, S.HEAD].flatMap(
        (s) => sectionSubtree(s, table.configuration),
      );
      const torso = segmentBodySurfaces(
        surfaces,
        omitted,
        table.sectionCuts,
      ).surfaces;
      const remaining = createGalleryVerifier(torso, table, level, tonnage);
      for (const [name, count] of [
        [laser, 12],
        ['SRM 4', 4],
        ['LRM 15', 3],
        ['Rocket Launcher 15', 3],
      ] as const) {
        const bank = [L.LEFT_TORSO, L.RIGHT_TORSO].flatMap((loc) =>
          row(loc, Array(count).fill(name)),
        );
        expect(remaining.checkLoadout(bank)).toEqual([]);
      }
    },
    240_000,
  );

  itWithModels(
    'separates ordinary guns, paired arm launchers and torso racks on ' + level,
    async () => {
      const {
        tonnage,
        [level]: {
          surfaces,
          record: { table },
        },
      } = await measured();
      const verifier = createGalleryVerifier(surfaces, table, level, tonnage);
      for (const [location, slots] of sections) {
        const check = (names: string[]) =>
          expect([
            location,
            names,
            verifier.checkLoadout(row(location, names)),
          ]).toEqual([location, names, []]);
        for (const [name, cost] of [
          [laser, 1],
          ['Machine Gun', 1],
          ['SRM 2', 1],
          ['SRM 4', 1],
          ['SRM 6', 2],
          ['LRM 5', 1],
          ['LRM 10', 2],
          ['LRM 15', 3],
          ['Large Laser', 2],
          ['PPC', 3],
          ['AC/5', 4],
        ] as const)
          for (let n = 1; n <= 4 && n * cost <= slots; n++)
            check(Array(n).fill(name));
        if (slots < 8) continue;
        for (const names of [
          ['LRM 15', 'LRM 15', 'LRM 10'],
          ['LRM 15', 'LRM 10', 'SRM 4', laser],
          ['AC/5', 'Large Laser', 'SRM 2', laser],
          ['PPC', 'SRM 6', 'LRM 5', laser],
          [laser, laser, 'AC/5'],
          [laser, 'PPC', 'PPC'],
          ['SRM 4', 'SRM 4', 'SRM 4', 'LRM 15'],
          ['SRM 2', 'LRM 15', 'SRM 2', 'LRM 15'],
        ]) {
          check(names);
          check([...names].reverse());
        }
        for (let mask = 0; mask < 16; mask++)
          check([0, 1, 2, 3].map((i) => (mask & (1 << i) ? 'SRM 4' : laser)));
      }
      const banks = sections.flatMap(([loc, slots]) =>
        slots === 8
          ? row(loc, ['LRM 15', 'LRM 15', 'LRM 10'])
          : slots === 12
            ? row(loc, Array(3).fill('LRM 15'))
            : [],
      );
      expect(verifier.checkLoadout(banks)).toEqual([]);
      const fours = ['SRM 4', 'LRM 10'].map((name) =>
        sections.flatMap(([loc, slots]) =>
          slots >= 8 ? row(loc, Array(4).fill(name)) : [],
        ),
      );
      for (const loadout of fours)
        expect(verifier.checkLoadout(loadout)).toEqual([]);
      expect(
        hangingBacks(table, [banks, full, ...fours], {
          body: surfaces,
          level,
          tonnage,
        }).flat(),
      ).toEqual([]);
    },
    240_000,
  );
}
