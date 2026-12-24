import { Box3, Vector3 } from 'three';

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
import { detailComparison } from '../gallery/registration';
import { createGalleryVerifier } from '../gallery/verify';
import { segmentBodySurfaces } from '../meshMemory';
import { crosses, meshTree, contactPoints } from '../mounts/checks';
import { weaponSizeFailures } from '../weaponSizeCheck';
import {
  exactGalleryPrint,
  galleryPrintFixture,
} from './galleryPrint.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const id = 'trebuchet-tbt-5n';
async function measure() {
  const { body } = exactGalleryPrint(id).job;
  const { asset, geometry, stock, stockId, board, studio } =
    await galleryPrintFixture(id)();
  const input = {
    asset,
    geometry,
    stockId,
    body,
    views: false,
    loadouts: stock.map(({ roster }) => roster.loadout),
  };
  const high = await measureLevel(input, MountLevel.Studio, studio);
  const low = await measureLevel(
    input,
    MountLevel.Board,
    board,
    high.record.table.hardpoints,
  );
  return { stock, tonnage: body.tonnage, studio: high, board: low };
}
let result: ReturnType<typeof measure> | undefined;
const read = () => (result ??= measure());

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
    instanceId: location + '-' + i,
    name,
    equipmentId: name,
    location,
    isRearMounted: false,
  }));
}
const battery = sections.flatMap(([location, count]) =>
  row(location, Array(count).fill(laser)),
);

itWithModels(
  'fits all 67 ranged weapons of the 13 Trebuchets at medium size',
  async () => {
    const { stock, tonnage, studio, board } = await read();
    expect(tonnage).toBe(50);
    expect(
      detailComparison(
        studio.record.table.hardpoints,
        board.record.table.hardpoints,
      ).filter((d) => d.issue),
    ).toEqual([]);
    expect(stock).toHaveLength(13);
    expect(stock.flatMap((s) => s.status.weapons)).toHaveLength(67);
    for (const { record, stockIssues, stockBacks } of [studio, board]) {
      expect(record.table.chassisId).toBe(id);
      expect(record.removals).toHaveLength(5);
      expect(record.issues).toEqual([]);
      expect(record.customIssues).toEqual([]);
      expect(record.probeIssues).toEqual([]);
      expect(stockIssues.flat()).toEqual([]);
      expect(stockBacks.flat()).toEqual([]);
      expect(record.registrationIssues).toEqual([]);
      expect(record.sectionIssues).toEqual([]);
    }
    for (const { variant, loadout } of [
      ...stock.map(({ id: variant, roster }) => ({
        variant,
        loadout: roster.loadout,
      })),
      { variant: 'full', loadout: battery },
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
  240000,
);

for (const level of LEVELS) {
  itWithModels(
    'keeps 47 forward points on their own armor at ' + level,
    async () => {
      const {
        stock,
        tonnage,
        [level]: {
          surfaces,
          record: { table, customLoadout },
        },
      } = await read();
      const verifier = createGalleryVerifier(surfaces, table, level, tonnage);
      expect(verifier.checkSections()).toEqual([]);
      expect(verifier.checkLoadout(customLoadout)).toEqual([]);
      const without = (...ids: S[]) =>
        meshTree(
          segmentBodySurfaces(
            surfaces,
            ids.flatMap((s) => sectionSubtree(s, table.configuration)),
            table.sectionCuts,
          ).surfaces,
        );
      const torso = without(S.LEFT_UPPER_ARM, S.RIGHT_UPPER_ARM, S.HEAD);
      const visor = groupBounds(
        surfaces.filter((s) => s.material === M.Eye),
        G.Upper,
      );
      expect(visor.has).toBe(true);
      // The mount must still meet its parent with the next joint off, and lose
      // that contact when the section itself leaves. A torso hit cannot hold an arm gun.
      const limbs = new Map(
        [
          [S.LEFT_UPPER_ARM, S.LEFT_FOREARM],
          [S.RIGHT_UPPER_ARM, S.RIGHT_FOREARM],
          [S.LEFT_FOREARM, S.LEFT_HAND],
          [S.RIGHT_FOREARM, S.RIGHT_HAND],
          [S.LEFT_SHIN, S.LEFT_FOOT],
          [S.RIGHT_SHIN, S.RIGHT_FOOT],
        ].map(
          ([section, child]) =>
            [
              section,
              { before: without(child), after: without(section) },
            ] as const,
        ),
      );
      function check(loadout: readonly IMiniatureMount[]) {
        const result = assembleCustomMount(
          { assetId: id, table, level, tonnage, loadout, bodySurfaces: [] },
          (seat, styles, at, size) => {
            const hardware = seatHardware(seat, styles, at, size);
            if (!styles.length) return hardware;
            const [x, y] = seat.anchor.rest.forward;
            expect(Math.atan2(Math.abs(x), y)).toBeLessThanOrEqual(
              Math.PI / 36,
            );
            expect(styles).toHaveLength(1);
            const gun = hardware.weapons[0];
            if (seat.location === L.HEAD) {
              expect(groupBounds(gun, G.Upper).hi[2]).toBeLessThan(visor.lo[2]);
              return hardware;
            }
            const limb = limbs.get(seat.section);
            const bracket = seat.extraPoint?.side;
            const part = meshTree(
              bracket ? hardware.supports : [...hardware.supports, ...gun],
            );
            const armor = limb?.before ?? torso;
            expect([seat.id, crosses(part, armor)]).toEqual([seat.id, true]);
            if (limb) {
              const whole = bracket
                ? meshTree([...hardware.supports, ...gun])
                : part;
              expect([seat.id, crosses(whole, limb.after)]).toEqual([
                seat.id,
                false,
              ]);
            }
            if (bracket) {
              // Check both dimensions of the footprint. A single edge hit doesn't
              // show that the bracket lies along the plate.
              const span = new Box3()
                .setFromPoints(contactPoints(part, armor))
                .getSize(new Vector3());
              expect(bracket === 'bottom' ? span.x : span.z).toBeGreaterThan(
                0.4,
              );
              expect(span.y).toBeGreaterThan(
                0.7 * (part.box.max.y - part.box.min.y),
              );
            }
            return hardware;
          },
        );
        expect(result.leftOff).toEqual([]);
        return new Set(result.placements.map((p) => p.hardpointId)).size;
      }
      for (const { roster, status } of stock)
        expect(check(roster.loadout)).toBe(status.weapons.length);
      expect(check(battery)).toBe(47);
      const banks = [
        battery,
        ...['SRM 4', 'LRM 15'].map((g) =>
          sections.flatMap(([loc, count]) =>
            count < 8
              ? []
              : row(
                  loc,
                  count === 8 && g === 'LRM 15'
                    ? [g, g, 'LRM 10']
                    : Array(4).fill(g),
                ),
          ),
        ),
      ];
      for (const bank of banks) {
        expect(verifier.checkLoadout(bank)).toEqual([]);
        expect(check(bank)).toBe(bank.length);
      }
      expect(
        hangingBacks(table, banks, { body: surfaces, level, tonnage }).flat(),
      ).toEqual([]);
    },
    240000,
  );

  itWithModels(
    'clears ordinary and mixed guns in each section at ' + level,
    async () => {
      const {
        tonnage,
        [level]: {
          surfaces,
          record: { table },
        },
      } = await read();
      const verifier = createGalleryVerifier(surfaces, table, level, tonnage);
      for (const [location, count] of sections) {
        const check = (guns: string[]) =>
          expect([
            location,
            guns,
            verifier.checkLoadout(row(location, guns)),
          ]).toEqual([location, guns, []]);
        for (const [name, slots] of [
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
        ] as const) {
          for (let n = 1; n <= 4 && slots * n <= count; n++)
            check(Array(n).fill(name));
        }
        if (count < 8) continue;
        for (const mixed of [
          ['LRM 15', 'LRM 15', 'LRM 10'],
          ['AC/5', 'PPC', laser],
          ['LRM 10', 'Large Laser', 'SRM 2', 'LRM 5'],
          ['LRM 15', 'SRM 4', 'SRM 6', laser],
        ]) {
          check(mixed);
          check([...mixed].reverse());
        }
        for (let mask = 0; mask < 16; mask++)
          check([0, 1, 2, 3].map((i) => (mask & (1 << i) ? 'SRM 4' : laser)));
      }
    },
    240000,
  );
}
