/**
 * The Thunderbolt gallery fits the primitive casting at heavy weapon size.
 * @spec docs/miniature-weapon-mounts.md
 */
import type { IMiniatureMount } from '@/components/gameplay/miniatureWorkshop/loadout/types';

import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { assembleCustomMount } from '@/components/gameplay/miniatureAssets/assembleCustomMount';
import { groupBounds } from '@/components/gameplay/miniatureAssets/surfaces';
import {
  LEVELS,
  MountLevel,
} from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { HardpointFacing } from '@/components/gameplay/miniatureHierarchy/hardpoints';
import {
  SectionId as S,
  sectionSubtree,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import { hangingBacks } from '../gallery/gunBacks';
import { measureLevel } from '../gallery/measure';
import { createGalleryVerifier } from '../gallery/verify';
import { seatHardware, segmentBodySurfaces } from '../meshMemory';
import { contactPoints, meshTree } from '../mounts/checks';
import { weaponSizeFailures } from '../weaponSizeCheck';
import {
  exactGalleryPrint,
  galleryPrintFixture,
} from './galleryPrint.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const id = 'thunderbolt-tdr-5s';
const load = galleryPrintFixture(id);

async function measure() {
  const { body } = exactGalleryPrint(id).job;
  const print = await load();
  const { geometry, asset, stockId, stock } = print;
  const loadouts = stock.map((row) => row.roster.loadout);
  const input = { asset, geometry, body, stockId, loadouts, views: false };
  const studio = await measureLevel(input, MountLevel.Studio, print.studio);
  const board = await measureLevel(
    input,
    MountLevel.Board,
    print.board,
    studio.record.table.hardpoints,
  );
  return { stock, tonnage: body.tonnage, studio, board };
}

let cached: ReturnType<typeof measure> | undefined;
const measured = () => (cached ??= measure());

function guns(location: L, names: readonly string[]): IMiniatureMount[] {
  return names.map((name, i) => ({
    instanceId: `${location}:${i}:${name}`,
    equipmentId: name,
    name,
    location,
    isRearMounted: false,
  }));
}

const sides = [L.LEFT_TORSO, L.RIGHT_TORSO];
const arms = [L.LEFT_ARM, L.RIGHT_ARM];
const sections = [
  [L.HEAD, 1],
  [L.CENTER_TORSO, 2],
  [L.LEFT_LEG, 2],
  [L.RIGHT_LEG, 2],
  ...arms.map((location) => [location, 8] as const),
  ...sides.map((location) => [location, 12] as const),
] as const;

const repeat = (name: string, count: number) => Array<string>(count).fill(name);
const battery = sections.flatMap(([location, slots]) =>
  guns(location, repeat('Medium Laser', slots)),
);

// Exercise the largest repeated sets that fit the section, up to four guns.
const ordinary = [
  ['Medium Laser', 1],
  ['Machine Gun', 1],
  ['SRM 2', 1],
  ['SRM 4', 1],
  ['LRM 5', 1],
  ['Large Laser', 2],
  ['SRM 6', 2],
  ['LRM 10', 2],
  ['PPC', 3],
  ['AC/5', 4],
  ['LRM 15', 3],
] as const;

itWithModels(
  'fits all 246 stock guns and the 47-laser battery at table size',
  async () => {
    const { stock, tonnage, studio, board } = await measured();
    expect(stock).toHaveLength(36);
    expect(stock.flatMap((row) => row.status.weapons)).toHaveLength(246);
    expect(tonnage).toBe(65);
    for (const found of [studio, board]) {
      expect(found.record.table.chassisId).toBe('thunderbolt-primitive');
      expect(found.record.registrationIssues).toEqual([]);
      expect(found.stockIssues.flat()).toEqual([]);
      expect(found.stockBacks.flat()).toEqual([]);
    }
    for (const { variant, loadout } of [
      ...stock.map(({ id: variant, roster }) => ({
        variant,
        loadout: roster.loadout,
      })),
      { variant: 'thunderbolt-custom', loadout: battery },
    ]) {
      expect(
        weaponSizeFailures({
          variant,
          loadout,
          tonnage,
          table: studio.record.table,
          boardTable: board.record.table,
        }),
      ).toEqual([]);
    }
  },
  240_000,
);

for (const level of LEVELS) {
  itWithModels(
    'clears ordinary guns and mixed launcher sets on ' + level,
    async () => {
      const {
        tonnage,
        [level]: {
          record: { table },
          surfaces,
        },
      } = await measured();
      const verifier = createGalleryVerifier(surfaces, table, level, tonnage);
      function check(location: L, names: string[]) {
        const issues = verifier.checkLoadout(guns(location, names));
        expect({ location, names, issues }).toEqual({
          location,
          names,
          issues: [],
        });
      }
      for (const [location, slots] of sections) {
        for (const [name, size] of ordinary) {
          const limit = Math.min(4, Math.floor(slots / size));
          for (let n = 1; n <= limit; n++) check(location, repeat(name, n));
        }
        if (slots < 2) continue;
        const mixed = ['Medium Laser', 'SRM 4', 'Machine Gun'].slice(0, slots);
        check(location, mixed);
        check(location, [...mixed].reverse());
        if (slots < 8) continue;
        check(location, ['LRM 15', 'LRM 15', 'LRM 10']);
        check(location, ['Medium Laser', 'Medium Laser', 'AC/5']);
        check(location, ['SRM 4', 'SRM 4', 'SRM 4', 'LRM 10']);
        check(location, ['Medium Laser', 'Medium Laser', 'SRM 4', 'LRM 15']);
        check(location, ['LRM 15', 'LRM 10', 'SRM 4', 'Medium Laser']);
      }
    },
    240_000,
  );

  itWithModels(
    'keeps the head launcher above the cockpit glass on ' + level,
    async () => {
      const {
        tonnage,
        [level]: {
          record: { table },
          surfaces,
        },
      } = await measured();
      const visor = groupBounds(
        surfaces.filter((s) => s.material === M.Eye),
        G.Upper,
      );
      const rack = assembleCustomMount({
        assetId: table.chassisId,
        bodySurfaces: [],
        level,
        table: {
          ...table,
          hardpoints: table.hardpoints.filter(
            (seat) => seat.location === L.HEAD,
          ),
        },
        tonnage,
        loadout: guns(L.HEAD, ['SRM 4']),
      });
      expect(rack.placements).toHaveLength(1);
      expect(visor.has).toBe(true);
      expect(groupBounds(rack.surfaces, G.Upper).lo[2]).toBeGreaterThan(
        visor.hi[2],
      );
    },
    240_000,
  );

  itWithModels(
    'keeps each right arm gun exactly while its supporting armor remains on ' +
      level,
    async () => {
      const {
        tonnage,
        [level]: {
          record: { table },
          surfaces,
        },
      } = await measured();
      const loadout = guns(L.RIGHT_ARM, repeat('Medium Laser', 8));
      const arm = table.hardpoints.filter((s) => s.location === L.RIGHT_ARM);
      expect(arm).toHaveLength(8);
      for (const loss of [S.RIGHT_HAND, S.RIGHT_FOREARM]) {
        const omittedSections = sectionSubtree(loss, table.configuration);
        const bare = segmentBodySurfaces(
          surfaces,
          omittedSections,
          table.sectionCuts,
        );
        const body = meshTree(bare.surfaces);
        const supported = arm.filter((seat) => {
          const { supports, weapons } = seatHardware(
            seat,
            ['laser.s2'],
            level,
            {
              tonnage,
              chassisId: table.chassisId,
            },
          );
          const base = supports.length ? supports : weapons[0];
          return contactPoints(meshTree(base), body).length > 0;
        });
        const { placements } = assembleCustomMount({
          assetId: table.chassisId,
          bodySurfaces: surfaces,
          level,
          table,
          tonnage,
          loadout,
          omittedSections,
        });
        expect(placements.map((p) => p.hardpointId).sort()).toEqual(
          supported.map((s) => s.id).sort(),
        );
      }
    },
    240_000,
  );

  itWithModels(
    'supports 47 separate lasers and keeps the torso guns after arm loss on ' +
      level,
    async () => {
      const {
        tonnage,
        [level]: {
          record: { table },
          surfaces,
        },
      } = await measured();
      const verifier = createGalleryVerifier(surfaces, table, level, tonnage);
      expect(verifier.checkSections()).toEqual([]);
      for (const seat of table.hardpoints) {
        const [x, y] = seat.anchor.rest.forward;
        const ahead = seat.facing === HardpointFacing.FRONT ? y : -y;
        expect(Math.atan2(Math.abs(x), ahead)).toBeLessThanOrEqual(
          Math.PI / 36,
        );
      }
      expect(verifier.checkLoadout(battery)).toEqual([]);
      expect(
        hangingBacks(table, [battery], { body: surfaces, level, tonnage }),
      ).toEqual([[]]);
      const { placements } = assembleCustomMount({
        assetId: table.chassisId,
        bodySurfaces: [],
        level,
        table,
        tonnage,
        loadout: battery,
      });
      expect(new Set(placements.map((p) => p.hardpointId)).size).toBe(47);

      const omitted = [S.LEFT_UPPER_ARM, S.RIGHT_UPPER_ARM].flatMap((section) =>
        sectionSubtree(section, table.configuration),
      );
      const damaged = segmentBodySurfaces(surfaces, omitted, table.sectionCuts);
      // A single rim crossing can hold the gun in the clearance test.
      // Require a triangle of contact on the supporting armor as well.
      const hull = meshTree(surfaces);
      const armless = meshTree(damaged.surfaces);
      for (const seat of table.hardpoints) {
        if (!seat.saddle && !seat.extraPoint?.side) continue;
        const body = sides.includes(seat.location) ? armless : hull;
        const { supports } = seatHardware(seat, ['laser.s2'], level, {
          tonnage,
          chassisId: table.chassisId,
        });
        const contacts = contactPoints(meshTree(supports), body);
        expect(contacts.length).toBeGreaterThan(2);
        const origin = contacts[0].clone();
        const edges = contacts.map((point) => point.sub(origin));
        const longest = edges.reduce((a, b) =>
          a.lengthSq() > b.lengthSq() ? a : b,
        );
        const area =
          Math.max(
            ...edges.map((edge) => edge.clone().cross(longest).length()),
          ) / 2;
        expect([seat.id, area > 0.1]).toEqual([seat.id, true]);
      }
      const torso = battery.filter(
        (gun) => gun.location && sides.includes(gun.location),
      );
      expect(torso).toHaveLength(24);
      expect(
        createGalleryVerifier(
          damaged.surfaces,
          table,
          level,
          tonnage,
        ).checkLoadout(torso),
      ).toEqual([]);
    },
    240_000,
  );
}
