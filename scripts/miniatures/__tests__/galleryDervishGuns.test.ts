/**
 * Dervish weapons on the gallery body with its finished torso and hip cuts.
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
  SectionId as S,
  sectionSubtree,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import { measureLevel } from '../gallery/measure';
import { createGalleryVerifier } from '../gallery/verify';
import { segmentBodySurfaces } from '../meshMemory';
import { weaponSizeFailures } from '../weaponSizeCheck';
import { DERVISH } from './galleryDervish.test-support';
import {
  exactGalleryPrint,
  galleryPrintFixture,
} from './galleryPrint.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const load = galleryPrintFixture(DERVISH);
async function measure() {
  const { body } = exactGalleryPrint(DERVISH).job;
  const print = await load();
  const { geometry, asset, stockId, stock } = print;
  const loadouts = stock.map(({ roster }) => roster.loadout);
  const input = { asset, geometry, body, stockId, loadouts, views: false };
  const studio = await measureLevel(input, MountLevel.Studio, print.studio);
  const board = await measureLevel(
    input,
    MountLevel.Board,
    print.board,
    studio.record.table.hardpoints,
  );
  const { tonnage } = body;
  function fixture(level: MountLevel, found: typeof studio) {
    const { table } = found.record;
    return {
      found,
      options: { assetId: DERVISH, level, table, tonnage, bodySurfaces: [] },
      verifier: createGalleryVerifier(found.surfaces, table, level, tonnage),
    };
  }
  return {
    stock,
    tonnage,
    studio: fixture(MountLevel.Studio, studio),
    board: fixture(MountLevel.Board, board),
  };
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
const laser = 'Medium Laser';
function row(location: L, names: readonly string[]): IMiniatureMount[] {
  return names.map((name, i) => ({
    instanceId: `${location}:${i}:${name}`,
    equipmentId: name,
    name,
    location,
    isRearMounted: false,
  }));
}
const battery = sections.flatMap(([location, count]) =>
  row(location, Array(count).fill(laser)),
);

itWithModels(
  'gives every stock Dervish gun and every laser in the battery its own full-size place',
  async () => {
    const { stock, tonnage, studio, board } = await measured();
    expect(tonnage).toBe(55);
    expect(stock).toHaveLength(12);
    expect(stock.flatMap((s) => s.status.weapons)).toHaveLength(73);
    for (const { variant, loadout } of [
      ...stock.map(({ id, roster }) => ({
        variant: id,
        loadout: roster.loadout,
      })),
      { variant: 'dervish-battery', loadout: battery },
    ]) {
      expect(
        weaponSizeFailures({
          variant,
          loadout,
          tonnage,
          table: studio.options.table,
          boardTable: board.options.table,
        }),
      ).toEqual([]);
    }
  },
  240_000,
);

for (const level of LEVELS) {
  itWithModels(
    'keeps the stock guns supported and separates the 9D launchers and Lightbringer lasers on ' +
      level,
    async () => {
      const {
        stock,
        [level]: { found, options, verifier },
      } = await measured();
      const { table } = found.record;
      expect(found.stockIssues.flat()).toEqual([]);
      expect(found.stockBacks.flat()).toEqual([]);
      expect(found.record.registrationIssues).toEqual([]);
      const extra = new Set(
        table.hardpoints.filter((s) => s.extraPoint).map((s) => s.id),
      );
      const added: Readonly<Record<string, readonly string[]>> = {
        'dervish-dv-9d': [
          'lt-roof=missile.mml.s1.r5',
          'rt-roof=missile.mml.s1.r5',
        ],
        'dervish-dv-8d2-lightbringer': [
          'la-outer=laser.er.s2',
          'ra-outer=laser.er.s2',
        ],
      };
      expect(verifier.checkSections()).toEqual([]);
      expect(verifier.checkLoadout(found.record.customLoadout)).toEqual([]);
      for (const { id, roster, status } of stock) {
        const { placements, leftOff } = assembleCustomMount({
          ...options,
          loadout: roster.loadout,
        });
        expect(leftOff).toEqual([]);
        expect(new Set(placements.map((p) => p.hardpointId)).size).toBe(
          status.weapons.length,
        );
        const fitted = placements
          .filter((p) => extra.has(p.hardpointId))
          .map((p) => p.hardpointId + '=' + p.style)
          .sort();
        expect([id, fitted]).toEqual([id, added[id] ?? []]);
      }
    },
    240_000,
  );

  itWithModels(
    'holds 47 forward lasers together and keeps the torso battery attached after losing both arms on ' +
      level,
    async () => {
      const {
        [level]: { found, options, verifier },
      } = await measured();
      const { table, tonnage } = options;
      for (const [location, slots] of sections) {
        const guns = battery.filter((m) => m.location === location);
        for (let i = 1; i <= slots; i++)
          expect([
            location,
            i,
            verifier.checkLoadout(guns.slice(0, i)),
          ]).toEqual([location, i, []]);
      }
      expect(verifier.checkLoadout(battery)).toEqual([]);
      const { placements } = assembleCustomMount({
        ...options,
        loadout: battery,
      });
      expect(new Set(placements.map((p) => p.hardpointId)).size).toBe(47);
      // The arm pod covers leave with the arms. Every torso saddle must
      // still meet the remaining armor at its own connection.
      const omitted = [S.LEFT_UPPER_ARM, S.RIGHT_UPPER_ARM].flatMap((s) =>
        sectionSubtree(s, table.configuration),
      );
      const damaged = segmentBodySurfaces(
        found.surfaces,
        omitted,
        table.sectionCuts,
      );
      const torso = battery.filter(
        (m) => m.location === L.LEFT_TORSO || m.location === L.RIGHT_TORSO,
      );
      expect(
        createGalleryVerifier(
          damaged.surfaces,
          {
            ...table,
            hardpoints: table.hardpoints.filter(
              (s) => !omitted.includes(s.section),
            ),
          },
          level,
          tonnage,
        ).checkLoadout(torso),
      ).toEqual([]);
    },
    240_000,
  );

  itWithModels(
    'clears the visor, ordinary guns and mixed launcher banks on ' + level,
    async () => {
      const {
        [level]: { found, options, verifier },
      } = await measured();
      const visor = groupBounds(
        found.surfaces.filter((s) => s.material === M.Eye),
        G.Upper,
      );
      expect(visor.has).toBe(true);
      const ordinary = [
        [laser, 1],
        ['Machine Gun', 1],
        ['SRM 2', 1],
        ['SRM 4', 1],
        ['LRM 5', 1],
        ['SRM 6', 2],
        ['LRM 10', 2],
        ['Large Laser', 2],
        ['PPC', 3],
        ['AC/5', 4],
        ['LRM 15', 4],
      ] as const;
      for (const [location, slots] of sections) {
        function check(names: string[]) {
          const loadout = row(location, names);
          expect([location, names, verifier.checkLoadout(loadout)]).toEqual([
            location,
            names,
            [],
          ]);
          if (location === L.HEAD)
            assembleCustomMount(
              { ...options, loadout },
              (seat, styles, at, sizing) => {
                const hardware = seatHardware(seat, styles, at, sizing);
                if (seat.location === L.HEAD)
                  expect(
                    groupBounds(hardware.weapons[0], G.Upper).hi[2],
                  ).toBeLessThan(visor.lo[2]);
                return hardware;
              },
            );
        }
        for (const [name, size] of ordinary)
          for (let i = 1; i <= Math.min(4, Math.floor(slots / size)); i++)
            check(Array(i).fill(name));
        if (slots < 8) continue;
        // Use the four widest places first, even for a geometry-only
        // combination that would exceed the critical slot budget.
        check(Array(4).fill('LRM 15'));
        for (const names of [
          [laser, 'SRM 4', 'Machine Gun'],
          ['LRM 15', 'SRM 6', laser],
          ['LRM 10', 'Large Laser', 'SRM 2', 'LRM 5'],
          ['AC/5', 'PPC', laser],
          ['LRM 15', 'LRM 10', 'SRM 4', laser],
        ]) {
          check(names);
          check([...names].reverse());
        }
        for (let mask = 0; mask < 16; mask++)
          check([0, 1, 2, 3].map((i) => (mask & (1 << i) ? 'SRM 4' : laser)));
      }
      // The outer torso row must clear the adjacent arm in a complete fit.
      for (const rack of ['SRM 4', 'LRM 10']) {
        const mixed = sections.flatMap(([location, slots]) => {
          const racks = slots >= 8 ? 4 : 0;
          const remaining = slots - racks * (rack === 'LRM 10' ? 2 : 1);
          return row(location, [
            ...Array(racks).fill(rack),
            ...Array(remaining).fill(laser),
          ]);
        });
        expect([rack, verifier.checkLoadout(mixed)]).toEqual([rack, []]);
      }
    },
    240_000,
  );
}
