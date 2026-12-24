/** @spec docs/miniature-weapon-mounts.md */
import { existsSync } from 'node:fs';
import { join } from 'node:path';

import type { IMiniatureMount } from '@/components/gameplay/miniatureWorkshop/loadout/types';

import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { assembleCustomMount } from '@/components/gameplay/miniatureAssets/assembleCustomMount';
import { assetFile } from '@/components/gameplay/miniatureAssets/pack';
import { seatHardware } from '@/components/gameplay/miniatureAssets/seatHardware';
import {
  LEVELS,
  MountLevel,
} from '@/components/gameplay/miniatureAssets/weaponGeometry';
import {
  SectionId as S,
  sectionSubtree,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartMaterial as M } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import { hangingBacks } from '../gallery/gunBacks';
import { galleryDir } from '../gallery/inputs';
import { measureLevel } from '../gallery/measure';
import { createGalleryVerifier } from '../gallery/verify';
import { segmentBodySurfaces } from '../meshMemory';
import { crosses, meshTree } from '../mounts/checks';
import { weaponSizeFailures } from '../weaponSizeCheck';
import {
  exactGalleryPrint,
  galleryPrintFixture,
} from './galleryPrint.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const reference = 'charger-cgr-1a1';
// Also exercise a staging checkout with just this print. Loading the fixture
// verifies both levels against the manifest before measuring either one.
const testCharger = existsSync(
  join(galleryDir, assetFile(reference, MountLevel.Studio)),
)
  ? it
  : itWithModels;
const capacity = [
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

function row(location: L, names: string[]): IMiniatureMount[] {
  return names.map((name, index) => ({
    instanceId: `${location}-${index}`,
    equipmentId: name,
    name,
    location,
    isRearMounted: false,
  }));
}
const battery = capacity.flatMap(([location, slots]) =>
  row(location, Array(slots).fill(laser)),
);

async function measure() {
  const { body } = exactGalleryPrint(reference).job;
  const { geometry, asset, stockId, stock, studio, board } =
    await galleryPrintFixture(reference)();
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
let cached: ReturnType<typeof measure> | undefined;
const measured = () => (cached ??= measure());

testCharger(
  'fits the 70 ranged weapons of all 14 Chargers at assault size',
  async () => {
    const { stock, tonnage, studio, board } = await measured();
    expect(tonnage).toBe(80);
    expect(stock).toHaveLength(14);
    expect(stock.flatMap(({ status }) => status.weapons)).toHaveLength(70);
    for (const found of [studio, board]) {
      expect(found.record.table.chassisId).toBe(reference);
      expect(found.record.removals).toEqual([]);
      expect(found.stockIssues.flat()).toEqual([]);
      expect(found.stockBacks.flat()).toEqual([]);
      expect(found.record.registrationIssues).toEqual([]);
    }
    for (const design of [
      ...stock.map(({ id, roster }) => ({
        variant: id,
        loadout: roster.loadout,
      })),
      { variant: 'charger-custom', loadout: battery },
    ])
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
  testCharger(
    'holds 47 separate forward lasers on the armor they leave with on ' + level,
    async () => {
      const {
        tonnage,
        [level]: {
          surfaces,
          record: { table, customLoadout },
        },
      } = await measured();
      const verifier = createGalleryVerifier(surfaces, table, level, tonnage);
      expect(verifier.checkLoadout(battery)).toEqual([]);
      expect(verifier.checkLoadout(customLoadout)).toEqual([]);
      expect(verifier.checkSections()).toEqual([]);
      const visor = meshTree(surfaces.filter((s) => s.material === M.Eye));
      const remaining = new Map<S, ReturnType<typeof meshTree>>();
      const without = (section: S) => {
        if (!remaining.has(section))
          remaining.set(
            section,
            meshTree(
              segmentBodySurfaces(
                surfaces,
                sectionSubtree(section, table.configuration),
                table.sectionCuts,
              ).surfaces,
            ),
          );
        return remaining.get(section)!;
      };
      const child = new Map([
        [S.LEFT_UPPER_ARM, S.LEFT_FOREARM],
        [S.RIGHT_UPPER_ARM, S.RIGHT_FOREARM],
        [S.LEFT_FOREARM, S.LEFT_HAND],
        [S.RIGHT_FOREARM, S.RIGHT_HAND],
        [S.LEFT_SHIN, S.LEFT_FOOT],
        [S.RIGHT_SHIN, S.RIGHT_FOOT],
      ]);
      const intact = meshTree(surfaces);
      const { placements } = assembleCustomMount(
        {
          assetId: reference,
          level,
          table,
          tonnage,
          loadout: battery,
          bodySurfaces: [],
        },
        (seat, styles, at, sizing) => {
          const hardware = seatHardware(seat, styles, at, sizing);
          expect(styles).toEqual(['laser.s2']);
          expect(seat.anchor.rest.forward).toEqual([0, 1, 0]);
          const gear = meshTree([...hardware.weapons[0], ...hardware.supports]);
          if (seat.location === L.HEAD) {
            expect(gear.box.max.z).toBeLessThan(visor.box.min.z);
            expect(crosses(gear, without(S.HEAD))).toBe(false);
          }
          if (seat.location === L.HEAD || seat.location === L.CENTER_TORSO)
            expect(seat.anchor.rest.origin[0]).toBe(0);
          if (
            seat.location === L.RIGHT_ARM ||
            seat.location === L.LEFT_ARM ||
            seat.location === L.RIGHT_LEG ||
            seat.location === L.LEFT_LEG
          ) {
            // A mount held only by the next section would float after it was lost.
            const distal = child.get(seat.section);
            expect([
              seat.id,
              crosses(gear, distal ? without(distal) : intact),
              crosses(gear, without(seat.section)),
            ]).toEqual([seat.id, true, false]);
          }
          return hardware;
        },
      );
      expect(new Set(placements.map((p) => p.hardpointId)).size).toBe(47);
      const omitted = [S.LEFT_UPPER_ARM, S.RIGHT_UPPER_ARM, S.HEAD].flatMap(
        (s) => sectionSubtree(s, table.configuration),
      );
      const torso = segmentBodySurfaces(
        surfaces,
        omitted,
        table.sectionCuts,
      ).surfaces;
      const chest = battery.filter(
        (m) => m.location === L.LEFT_TORSO || m.location === L.RIGHT_TORSO,
      );
      expect(
        createGalleryVerifier(torso, table, level, tonnage).checkLoadout(chest),
      ).toEqual([]);
    },
    240_000,
  );
  testCharger(
    'clears ordinary guns and mixed launcher banks on ' + level,
    async () => {
      const {
        tonnage,
        [level]: {
          surfaces,
          record: { table },
        },
      } = await measured();
      const verifier = createGalleryVerifier(surfaces, table, level, tonnage);
      const banks = ['SRM 4', 'LRM 15'].map((name) =>
        capacity.flatMap(([loc, n]) => {
          if (n < 8) return [];
          return row(
            loc,
            name === 'SRM 4'
              ? Array(4).fill(name)
              : n === 8
                ? [name, name, 'LRM 10']
                : Array(4).fill(name),
          );
        }),
      );
      for (const bank of banks) expect(verifier.checkLoadout(bank)).toEqual([]);
      expect(
        hangingBacks(table, [battery, ...banks], {
          body: surfaces,
          level,
          tonnage,
        }).flat(),
      ).toEqual([]);
      for (const [location, slots] of capacity) {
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
          for (let n = 1; n <= Math.min(4, Math.floor(slots / cost)); n++)
            check(Array(n).fill(name));
        if (slots < 8) continue;
        for (const names of [
          ['LRM 15', 'LRM 15', 'SRM 6'],
          ['LRM 15', 'LRM 10', 'SRM 4', laser],
          ['AC/5', 'Large Laser', 'SRM 2', laser],
          ['PPC', 'SRM 6', 'LRM 5', laser],
        ]) {
          check(names);
          check([...names].reverse());
        }
        for (let mask = 0; mask < 16; mask++)
          check([0, 1, 2, 3].map((i) => (mask & (1 << i) ? 'SRM 4' : laser)));
      }
    },
    240_000,
  );
}
