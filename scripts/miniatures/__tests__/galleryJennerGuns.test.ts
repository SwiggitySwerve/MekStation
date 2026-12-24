/**
 * The JR7-F print carries the JR7-D family on two short, one-piece arms.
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
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import { measureLevel } from '../gallery/measure';
import { createGalleryVerifier } from '../gallery/verify';
import { segmentBodySurfaces } from '../meshMemory';
import { contactPoints, meshTree } from '../mounts/checks';
import { weaponSizeFailures } from '../weaponSizeCheck';
import {
  exactGalleryPrint,
  galleryPrintFixture,
} from './galleryPrint.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const reference = 'jenner-jr7-d';
const load = galleryPrintFixture(reference);
const laser = 'Medium Laser';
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

function row(location: L, names: readonly string[]): IMiniatureMount[] {
  return names.map((name, i) => ({
    instanceId: `${location}-${i}`,
    equipmentId: name,
    name,
    location,
    isRearMounted: false,
  }));
}
const battery = sections.flatMap(([location, count]) =>
  row(location, Array(count).fill(laser)),
);

async function measure() {
  const { body } = exactGalleryPrint(reference).job;
  const { tonnage } = body;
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
  function fixture(level: MountLevel, found: typeof studio) {
    const { table } = found.record;
    return {
      found,
      options: { assetId: asset.id, level, table, tonnage, bodySurfaces: [] },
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

itWithModels(
  'uses light weapon sizes for all 62 stock guns and the full battery',
  async () => {
    const { stock, tonnage, studio, board } = await measured();
    expect(tonnage).toBe(35);
    expect(stock).toHaveLength(15);
    expect(stock.flatMap((s) => s.status.weapons)).toHaveLength(62);
    for (const { variant, loadout } of [
      ...stock.map(({ id, roster }) => ({
        variant: id,
        loadout: roster.loadout,
      })),
      { variant: 'jenner-battery', loadout: battery },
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
    'supports each stock gun and keeps the JR10-X pair below the window on ' +
      level,
    async () => {
      const {
        stock,
        [level]: { found, options, verifier },
      } = await measured();
      expect(found.stockIssues.flat()).toEqual([]);
      expect(found.stockBacks.flat()).toEqual([]);
      expect(found.record.registrationIssues).toEqual([]);
      expect(verifier.checkSections()).toEqual([]);
      expect(verifier.checkLoadout(found.record.customLoadout)).toEqual([]);
      const visor = groupBounds(
        found.surfaces.filter((s) => s.material === M.Eye),
        G.Upper,
      );
      expect(visor.has).toBe(true);
      const hull = meshTree(found.surfaces.filter((s) => s.group === G.Upper));
      const pods = ['la-side=missile.mml.s1.r5', 'ra-side=missile.mml.s1.r5'];
      const additions: Readonly<Record<string, readonly string[]>> = {
        'jenner-jr10-x': ['hd-right=laser.s2'],
        'jenner-jr7-c2': pods,
        'jenner-jr7-c4': pods,
        'jenner-jr7-d-webster': ['la-side=laser.s2', 'ra-side=laser.s2'],
        'jenner-jr7-k-samuli': ['ra-side=missile.lrm.s2.r15'],
      };
      const extra = new Set(
        options.table.hardpoints.filter((s) => s.extraPoint).map((s) => s.id),
      );
      for (const { id, roster, status } of stock) {
        const { placements, leftOff } = assembleCustomMount(
          { ...options, loadout: roster.loadout },
          (seat, styles, at, sizing) => {
            const hardware = seatHardware(seat, styles, at, sizing);
            if (seat.section === S.HEAD)
              expect(
                groupBounds(hardware.weapons[0], G.Upper).hi[2],
              ).toBeLessThan(visor.lo[2]);
            if (seat.id === 'la-side' || seat.id === 'ra-side') {
              const cut = options.table.sectionCuts!.find(
                (c) => c.section === seat.section,
              )!;
              const sign = seat.id === 'la-side' ? -1 : 1;
              expect(seat.section).toBe(
                sign === -1 ? S.LEFT_UPPER_ARM : S.RIGHT_UPPER_ARM,
              );
              expect(seat.anchor.rest.forward).toEqual([0, 1, 0]);
              const contacts = contactPoints(meshTree(hardware.supports), hull);
              expect(contacts.length).toBeGreaterThan(0);
              expect(
                contacts.every((p) => sign * (p.x - cut.plane.point[0]) > 0),
              ).toBe(true);
            }
            return hardware;
          },
        );
        expect(leftOff).toEqual([]);
        expect(new Set(placements.map((p) => p.hardpointId)).size).toBe(
          status.weapons.length,
        );
        const fitted = placements
          .filter((p) => extra.has(p.hardpointId))
          .map((p) => p.hardpointId + '=' + p.style)
          .sort();
        expect([id, fitted]).toEqual([id, additions[id] ?? []]);
      }
    },
    240_000,
  );

  itWithModels(
    'holds 47 separate lasers and keeps all 24 side torso guns supported without arms on ' +
      level,
    async () => {
      const {
        [level]: { found, options, verifier },
      } = await measured();
      const { table, tonnage } = options;
      expect(verifier.checkLoadout(battery)).toEqual([]);
      const { placements } = assembleCustomMount({
        ...options,
        loadout: battery,
      });
      expect(new Set(placements.map((p) => p.hardpointId)).size).toBe(47);
      const mixed = sections.flatMap(([location, slots]) =>
        row(
          location,
          Array.from({ length: slots }, (_, i) =>
            slots >= 8 && i < 4 ? 'SRM 4' : laser,
          ),
        ),
      );
      expect(verifier.checkLoadout(mixed)).toEqual([]);
      const omitted = [S.LEFT_UPPER_ARM, S.RIGHT_UPPER_ARM];
      const damaged = segmentBodySurfaces(
        found.surfaces,
        omitted,
        table.sectionCuts!,
      );
      const torso = battery.filter(
        (m) => m.location === L.LEFT_TORSO || m.location === L.RIGHT_TORSO,
      );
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

  itWithModels(
    'fits ordinary guns, mixed rows and launcher banks on ' + level,
    async () => {
      const {
        [level]: { verifier },
      } = await measured();
      for (const [location, slots] of sections) {
        function check(names: string[]) {
          const issues = verifier.checkLoadout(row(location, names));
          expect([location, names, issues]).toEqual([location, names, []]);
        }
        // Slot counts only bound the ordinary rows. The full battery is a fit test.
        for (const [gun, cost] of [
          [laser, 1],
          ['Machine Gun', 1],
          ['SRM 2', 1],
          ['SRM 4', 1],
          ['LRM 5', 1],
          ['SRM 6', 2],
          ['LRM 10', 2],
          ['Large Laser', 2],
          ['LRM 15', 3],
          ['PPC', 3],
          ['AC/5', 4],
        ] as const) {
          const limit =
            gun === laser ? slots : Math.min(4, Math.floor(slots / cost));
          for (let n = 1; n <= limit; n++) check(Array(n).fill(gun));
        }
        if (slots < 8) continue;
        for (const names of [
          [laser, 'SRM 4', 'Machine Gun'],
          ['LRM 15', 'LRM 15', 'LRM 10'],
          ['AC/5', 'PPC', laser],
          ['LRM 10', 'Large Laser', 'SRM 2', 'LRM 5'],
          ['LRM 15', 'SRM 6', laser, 'SRM 4'],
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
