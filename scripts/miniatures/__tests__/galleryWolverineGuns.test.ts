/** @spec docs/miniature-weapon-mounts.md */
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
import { attached } from '../gallery/verifyFragments';
import { segmentBodySurfaces } from '../meshMemory';
import { meshTree } from '../mounts/checks';
import { weaponSizeFailures } from '../weaponSizeCheck';
import {
  exactGalleryPrint,
  galleryPrintFixture,
} from './galleryPrint.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const reference = 'wolverine-wvr-6r';
const load = galleryPrintFixture(reference);

async function measure() {
  const { body } = exactGalleryPrint(reference).job;
  const { asset, geometry, stockId, stock, studio, board } = await load();
  const loadouts = stock.map((v) => v.roster.loadout);
  const input = { asset, geometry, stockId, body, loadouts, views: false };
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
const slots = [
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
  return names.map((name, i) => ({
    instanceId: location + '-' + i,
    name,
    equipmentId: name,
    location,
    isRearMounted: false,
  }));
}
const battery = slots.flatMap(([loc, n]) => row(loc, Array(n).fill(laser)));

itWithModels(
  'fits every ranged weapon of all 26 Wolverines and all 47 lasers at medium size',
  async () => {
    const { stock, tonnage, studio, board } = await measured();
    expect(tonnage).toBe(55);
    expect(stock).toHaveLength(26);
    expect(stock.flatMap((v) => v.status.weapons)).toHaveLength(98);
    for (const found of [studio, board]) {
      expect(found.stockIssues.flat()).toEqual([]);
      expect(found.stockBacks.flat()).toEqual([]);
      expect(found.record.registrationIssues).toEqual([]);
      expect(found.record.sectionIssues).toEqual([]);
    }
    for (const design of [
      ...stock.map(({ id, roster }) => ({
        variant: id,
        loadout: roster.loadout,
      })),
      { variant: 'custom', loadout: battery },
    ]) {
      expect(
        weaponSizeFailures({
          ...design,
          tonnage,
          table: studio.record.table,
          boardTable: board.record.table,
        }),
      ).toEqual([]);
    }
  },
  240000,
);

for (const level of LEVELS) {
  itWithModels(
    'keeps the 6R launcher on the shoulder and the laser below the glass on ' +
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
      const input = {
        assetId: reference,
        level,
        table,
        tonnage,
        bodySurfaces: [],
      };
      const six = stock.find((v) => v.id === reference)!;
      const { placements } = assembleCustomMount({
        ...input,
        loadout: six.roster.loadout,
      });
      expect(placements.map((p) => p.hardpointId).sort()).toEqual([
        'hd-front',
        'lt-01-deck',
        'ra-front',
      ]);
      const visor = groupBounds(
        surfaces.filter((s) => s.material === M.Eye),
        G.Upper,
      );
      expect(visor.has).toBe(true);
      for (const name of [
        laser,
        'Medium Pulse Laser',
        'Medium X-Pulse Laser',
        'ER Medium Laser',
        'SRM 4',
      ]) {
        const head = assembleCustomMount({
          ...input,
          loadout: row(L.HEAD, [name]),
        });
        expect(head.placements).toHaveLength(1);
        expect(groupBounds(head.surfaces, G.Upper).hi[2]).toBeLessThan(
          visor.lo[2],
        );
      }
      const center = table.hardpoints.find((h) => h.id === 'ct-front')!;
      expect(
        center.anchor.kind === 'seat' && center.anchor.rest.origin[0],
      ).toBe(0);
    },
    240000,
  );

  itWithModels(
    'anchors every limb gun to the section that takes it away on ' + level,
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
      expect(verifier.checkLoadout(battery)).toEqual([]);
      const without = (root: S) =>
        segmentBodySurfaces(
          surfaces,
          sectionSubtree(root, table.configuration),
          table.sectionCuts,
        ).surfaces;
      // A forearm gun must still touch after hand loss and lose its support
      // after forearm loss. Repeat at each joint, including the shins.
      const limbs = new Map(
        [
          S.LEFT_UPPER_ARM,
          S.RIGHT_UPPER_ARM,
          S.LEFT_FOREARM,
          S.RIGHT_FOREARM,
          S.LEFT_HAND,
          S.RIGHT_HAND,
          S.LEFT_SHIN,
          S.RIGHT_SHIN,
        ].map((root) => {
          const below = sectionSubtree(root, table.configuration).filter(
            (s) => s !== root,
          );
          const kept = segmentBodySurfaces(
            surfaces,
            below,
            table.sectionCuts,
          ).surfaces;
          return [root, { kept, lost: without(root) }] as const;
        }),
      );
      const checked = new Set<string>();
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
          expect(seat.anchor.rest.forward).toEqual([0, 1, 0]);
          const limb = seat.section && limbs.get(seat.section);
          if (limb) {
            checked.add(seat.id);
            const part = meshTree([
              ...hardware.weapons.flat(),
              ...hardware.supports,
            ]);
            expect([
              seat.id,
              attached(part, seat.group, limb.kept),
              attached(part, seat.group, limb.lost),
            ]).toEqual([seat.id, true, false]);
          }
          return hardware;
        },
      );
      expect(checked.size).toBe(20);
      expect(new Set(placements.map((p) => p.hardpointId)).size).toBe(47);
      const omitted = [S.LEFT_UPPER_ARM, S.RIGHT_UPPER_ARM, S.HEAD].flatMap(
        (s) => sectionSubtree(s, table.configuration),
      );
      const bare = segmentBodySurfaces(
        surfaces,
        omitted,
        table.sectionCuts,
      ).surfaces;
      const chest = battery.filter(
        (m) => m.location === L.LEFT_TORSO || m.location === L.RIGHT_TORSO,
      );
      expect(
        createGalleryVerifier(bare, table, level, tonnage).checkLoadout(chest),
      ).toEqual([]);
    },
    240000,
  );

  itWithModels(
    'supports repeated guns and mixed banks on ' + level,
    async () => {
      const {
        tonnage,
        [level]: {
          record: { table },
          surfaces,
        },
      } = await measured();
      const verifier = createGalleryVerifier(surfaces, table, level, tonnage);
      const banks = [
        battery,
        slots.flatMap(([loc, n]) =>
          row(loc, Array(Math.min(n, 4)).fill('SRM 4')),
        ),
        slots.flatMap(([loc, n]) =>
          n < 8
            ? []
            : row(loc, ['LRM 15', 'LRM 15', n === 8 ? 'LRM 10' : 'LRM 15']),
        ),
      ];
      for (const bank of banks) expect(verifier.checkLoadout(bank)).toEqual([]);
      expect(
        hangingBacks(table, banks, { body: surfaces, level, tonnage }).flat(),
      ).toEqual([]);
      for (const [location, n] of slots) {
        const check = (names: string[]) =>
          expect([
            location,
            names,
            verifier.checkLoadout(row(location, names)),
          ]).toEqual([location, names, []]);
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
          if (name === 'LRM 15' && n < 8) continue;
          for (let k = 1; k <= Math.min(n, name === 'LRM 15' ? 3 : 4); k++)
            check(Array(k).fill(name));
        }
        if (n < 8) continue;
        for (const mix of [
          ['LRM 15', 'LRM 15', 'SRM 6'],
          ['LRM 15', 'LRM 10', 'SRM 4', laser],
          ['PPC', 'SRM 6', 'LRM 5', laser],
          ['AC/5', 'Large Laser', 'SRM 2', laser],
        ]) {
          check(mix);
          check([...mix].reverse());
        }
        for (let mask = 0; mask < 16; mask++)
          check([0, 1, 2, 3].map((i) => (mask & (1 << i) ? 'SRM 4' : laser)));
      }
    },
    240000,
  );
}
