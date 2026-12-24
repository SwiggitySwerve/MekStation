/**
 * The gallery uses the ASN-22 print for the ASN-21 family.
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
import { segmentBodySurfaces } from '../meshMemory';
import { weaponSizeFailures } from '../weaponSizeCheck';
import {
  exactGalleryPrint,
  galleryPrintFixture,
} from './galleryPrint.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const reference = 'assassin-asn-21';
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
let cached: ReturnType<typeof measure> | undefined;
const measured = () => (cached ??= measure());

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
const battery = capacity.flatMap(([location, n]) =>
  row(location, Array(n).fill(laser)),
);

itWithModels(
  'fits all ten Assassin variants and the full battery at medium size',
  async () => {
    const { stock, tonnage, studio, board } = await measured();
    expect(stock).toHaveLength(10);
    expect(stock.flatMap(({ status }) => status.weapons)).toHaveLength(33);
    expect(tonnage).toBe(40);
    for (const found of [studio, board]) {
      expect(found.record.table.chassisId).toBe('assassin-asn-22');
      expect(found.stockIssues.flat()).toEqual([]);
      expect(found.stockBacks.flat()).toEqual([]);
      expect(found.record.registrationIssues).toEqual([]);
    }
    const cases = stock.map(({ id, roster }) => ({
      variant: id,
      loadout: roster.loadout,
    }));
    for (const design of [
      ...cases,
      { variant: 'assassin-custom', loadout: battery },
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
  itWithModels(
    'keeps the two Alice arm lasers separate and the chin gun below the visor on ' +
      level,
    async () => {
      const {
        stock,
        tonnage,
        [level]: {
          record: { table },
          surfaces,
        },
      } = await measured();
      const options = {
        assetId: table.chassisId,
        level,
        table,
        tonnage,
        bodySurfaces: [],
      };
      const alice = stock.find(({ id }) => id === 'assassin-asn-30-alice')!;
      const arms = assembleCustomMount({
        ...options,
        loadout: alice.roster.loadout,
      }).placements.filter((p) => p.section === S.RIGHT_FOREARM);
      expect(arms.map((p) => [p.hardpointId, p.style]).sort()).toEqual([
        ['ra-front', 'laser.er.s2'],
        ['ra-side', 'laser.er.s2'],
      ]);
      const visor = groupBounds(
        surfaces.filter((s) => s.material === M.Eye),
        G.Upper,
      );
      expect(visor.has).toBe(true);
      for (const name of ['Small Laser', laser, 'SRM 4']) {
        const head = assembleCustomMount({
          ...options,
          loadout: row(L.HEAD, [name]),
        });
        expect(head.placements).toHaveLength(1);
        expect(groupBounds(head.surfaces, G.Upper).hi[2]).toBeLessThan(
          visor.lo[2],
        );
      }
    },
    240_000,
  );

  itWithModels(
    'supports all 47 forward points and keeps the chest guns after losing the arms and head on ' +
      level,
    async () => {
      const {
        tonnage,
        [level]: {
          record: { table, customLoadout },
          surfaces,
        },
      } = await measured();
      const verifier = createGalleryVerifier(surfaces, table, level, tonnage);
      expect(verifier.checkSections()).toEqual([]);
      expect(verifier.checkLoadout(customLoadout)).toEqual([]);
      expect(verifier.checkLoadout(battery)).toEqual([]);
      const { placements } = assembleCustomMount({
        assetId: table.chassisId,
        level,
        table,
        tonnage,
        loadout: battery,
        bodySurfaces: [],
      });
      expect(new Set(placements.map((p) => p.hardpointId)).size).toBe(47);
      const omitted = [S.LEFT_UPPER_ARM, S.RIGHT_UPPER_ARM, S.HEAD].flatMap(
        (id) => sectionSubtree(id, table.configuration),
      );
      const damaged = segmentBodySurfaces(surfaces, omitted, table.sectionCuts);
      const chest = battery.filter(
        (m) => m.location === L.LEFT_TORSO || m.location === L.RIGHT_TORSO,
      );
      const remaining = createGalleryVerifier(
        damaged.surfaces,
        table,
        level,
        tonnage,
      );
      expect(remaining.checkLoadout(chest)).toEqual([]);
      for (const name of ['SRM 4', 'LRM 15']) {
        const racks = [L.LEFT_TORSO, L.RIGHT_TORSO].flatMap((location) =>
          row(location, Array(4).fill(name)),
        );
        expect(remaining.checkLoadout(racks)).toEqual([]);
      }
    },
    240_000,
  );

  itWithModels(
    'clears repeated guns and mixed racks in each section on ' + level,
    async () => {
      const {
        tonnage,
        [level]: {
          record: { table },
          surfaces,
        },
      } = await measured();
      const verifier = createGalleryVerifier(surfaces, table, level, tonnage);
      // Separate checks of the head and sternum missed an overlap between racks.
      const racks = capacity.flatMap(([location, slots]) =>
        row(location, Array(Math.min(4, slots)).fill('SRM 4')),
      );
      expect(verifier.checkLoadout(racks)).toEqual([]);
      // The boxes can clear one another while their rear corners miss the armor.
      const banks = [
        ...[L.LEFT_ARM, L.RIGHT_ARM].flatMap((location) =>
          row(location, Array(4).fill('SRM 4')),
        ),
        ...[L.LEFT_TORSO, L.RIGHT_TORSO].flatMap((location) =>
          row(location, Array(3).fill('LRM 15')),
        ),
      ];
      expect(verifier.checkLoadout(banks)).toEqual([]);
      expect(
        hangingBacks(table, [banks], { body: surfaces, level, tonnage }),
      ).toEqual([[]]);
      for (const [location, slots] of capacity) {
        const check = (names: string[]) => {
          expect([
            location,
            names,
            verifier.checkLoadout(row(location, names)),
          ]).toEqual([location, names, []]);
        };
        // Stress the hardware independently of the weight budget.
        for (const name of [
          laser,
          'Machine Gun',
          'SRM 2',
          'SRM 4',
          'SRM 6',
          'LRM 5',
          'LRM 10',
          'LRM 15',
          'Large Laser',
          'PPC',
          'AC/5',
        ]) {
          if (slots < 8 && name === 'LRM 15') continue;
          for (let n = 1; n <= Math.min(4, slots); n++)
            check(Array(n).fill(name));
        }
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
