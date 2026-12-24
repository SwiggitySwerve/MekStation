import type { IMiniatureMount } from '@/components/gameplay/miniatureWorkshop/loadout/types';

import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { assembleCustomMount } from '@/components/gameplay/miniatureAssets/assembleCustomMount';
import { seatHardware } from '@/components/gameplay/miniatureAssets/seatHardware';
import { groupBounds } from '@/components/gameplay/miniatureAssets/surfaces';
import {
  LEVELS,
  MountLevel,
} from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { inBounds } from '@/components/gameplay/miniatureHierarchy/bodySegmentationClip';
import { dot } from '@/components/gameplay/miniatureHierarchy/frames';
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
import { contactPoints, meshTree } from '../mounts/checks';
import { weaponSizeFailures } from '../weaponSizeCheck';
import {
  exactGalleryPrint,
  galleryPrintFixture,
} from './galleryPrint.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const reference = 'stinger-stg-3r';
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
  'fits all 19 Stinger variants and the full battery at light size',
  async () => {
    const { stock, tonnage, studio, board } = await measured();
    expect(stock).toHaveLength(19);
    expect(stock.flatMap(({ status }) => status.weapons)).toHaveLength(55);
    expect(tonnage).toBe(20);
    for (const found of [studio, board]) {
      expect(found.record.table.chassisId).toBe('stinger-tactical');
      expect(found.stockIssues.flat()).toEqual([]);
      expect(found.stockBacks.flat()).toEqual([]);
      expect(found.record.registrationIssues).toEqual([]);
      expect(found.record.probeIssues).toEqual([]);
      expect(found.record.customIssues).toEqual([]);
    }
    const cases = stock.map(({ id, roster }) => ({
      variant: id,
      loadout: roster.loadout,
    }));
    for (const design of [
      ...cases,
      { variant: 'stinger-custom', loadout: battery },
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
    'rests each gun on its own section and keeps the visor clear on ' + level,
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
        table,
        level,
        tonnage,
        bodySurfaces: [],
      };
      const visor = groupBounds(
        surfaces.filter((s) => s.material === M.Eye),
        G.Upper,
      );
      expect(visor.has).toBe(true);
      const armor = new Map(
        [G.Upper, G.Lower].map((group) => [
          group,
          meshTree(surfaces.filter((s) => s.group === group)),
        ]),
      );
      const checked = new Set<string>();
      const verify = (loadout: readonly IMiniatureMount[]) => {
        const { placements } = assembleCustomMount(
          { ...options, loadout },
          (seat, styles, at, sizing) => {
            const hardware = seatHardware(seat, styles, at, sizing);
            if (!styles.length) return hardware;
            const key = seat.id + ' ' + styles.join();
            if (checked.has(key)) return hardware;
            checked.add(key);
            expect(styles).toHaveLength(1);
            expect(seat.anchor.rest.forward[1]).toBeGreaterThanOrEqual(
              Math.cos(Math.PI / 36),
            );
            const gun = hardware.weapons[0];
            if (seat.section === S.HEAD)
              expect(groupBounds(gun, G.Upper).hi[2]).toBeLessThan(visor.lo[2]);
            const support = hardware.supports.length ? hardware.supports : gun;
            const touch = contactPoints(
              meshTree(support),
              armor.get(seat.group)!,
            );
            // Use the actual cut planes. A wrist gun must meet the forearm
            // between the elbow and hand, and a shin gun above the foot.
            const own = touch.filter(({ x, y, z }) => {
              const inside = (section: S) => {
                const cut = table.sectionCuts!.find(
                  (c) => c.section === section,
                );
                if (!cut) return section === S.CENTER_TORSO;
                return (
                  (!cut.bounds || inBounds(x, y, z, cut.bounds)) &&
                  dot([x, y, z], cut.plane.normal) >
                    dot(cut.plane.point, cut.plane.normal)
                );
              };
              return (
                inside(seat.section) &&
                !sectionSubtree(seat.section, table.configuration).some(
                  (id) => id !== seat.section && inside(id),
                )
              );
            });
            expect([key, own.length > 0]).toEqual([key, true]);
            // A corner grazing the armor is not enough to carry a bracket.
            if (seat.saddle || seat.extraPoint?.side) {
              const spans = (['x', 'y', 'z'] as const).map((axis) => {
                const values = own.map((p) => p[axis]);
                return Math.max(...values) - Math.min(...values);
              });
              expect([
                key,
                spans.filter((span) => span > 0.1).length >= 2,
              ]).toEqual([key, true]);
            }
            return hardware;
          },
        );
        expect(new Set(placements.map((p) => p.hardpointId)).size).toBe(
          placements.length,
        );
        return placements.length;
      };
      expect(verify(battery)).toBe(47);
      for (const design of stock)
        expect(verify(design.roster.loadout)).toBe(
          design.status.weapons.length,
        );
      for (const [loc, n] of capacity)
        for (const [name, cost] of [
          ['SRM 4', 1],
          ['LRM 15', 3],
        ] as const)
          verify(row(loc, Array(Math.min(4, Math.floor(n / cost))).fill(name)));
    },
    240000,
  );
  itWithModels(
    'fits ordinary guns and launcher banks on ' + level,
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
      const lost = [S.LEFT_UPPER_ARM, S.RIGHT_UPPER_ARM, S.HEAD].flatMap(
        (section) => sectionSubtree(section, table.configuration),
      );
      const stripped = segmentBodySurfaces(
        surfaces,
        lost,
        table.sectionCuts,
      ).surfaces;
      const chest = battery.filter(
        (m) => m.location === L.LEFT_TORSO || m.location === L.RIGHT_TORSO,
      );
      expect(
        createGalleryVerifier(stripped, table, level, tonnage).checkLoadout(
          chest,
        ),
      ).toEqual([]);
      for (const [location, slots] of capacity) {
        const check = (guns: string[]) => {
          expect([
            location,
            guns,
            verifier.checkLoadout(row(location, guns)),
          ]).toEqual([location, guns, []]);
        };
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
      const banks = capacity.flatMap(([loc, slots]) => [
        row(loc, Array(Math.min(4, slots)).fill('SRM 4')),
        row(loc, Array(Math.min(3, Math.floor(slots / 3))).fill('LRM 15')),
      ]);
      expect(
        hangingBacks(table, banks, { body: surfaces, level, tonnage }).flat(),
      ).toEqual([]);
    },
    240000,
  );
}
