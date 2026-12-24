/**
 * Every Marauder gun uses the same connection points in the gallery and
 * the custom assembler, including the two Streak racks on the 9M and 9M2.
 * @spec docs/miniature-weapon-mounts.md
 */
import type { IMiniatureMount } from '@/components/gameplay/miniatureWorkshop/loadout/types';

import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import {
  LEVELS,
  MountLevel,
} from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import { measureLevel } from '../gallery/measure';
import { canFitStockAdjustment } from '../gallery/stockAdjustment';
import { createGalleryVerifier } from '../gallery/verify';
import { weaponSizeFailures } from '../weaponSizeCheck';
import {
  exactGalleryPrint,
  galleryPrintFixture,
} from './galleryPrint.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const id = 'marauder-mad-3r';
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
  return { stock, body, studio, board };
}
let cached: ReturnType<typeof measure> | undefined;
const measured = () => (cached ??= measure());

function mounts(
  location: L,
  names: string[],
  isRearMounted = false,
): IMiniatureMount[] {
  return names.map((name, i) => ({
    instanceId: `${location}:${i}:${name}`,
    equipmentId: name,
    name,
    location,
    isRearMounted,
  }));
}

itWithModels(
  'sizes all 204 stock guns on the 40 Marauders without gallery-only fittings',
  async () => {
    const { stock, body, studio, board } = await measured();
    expect(stock).toHaveLength(40);
    expect(
      stock.reduce((total, row) => total + row.status.weapons.length, 0),
    ).toBe(204);
    for (const found of [studio, board]) {
      expect(found.record.table.chassisId).toBe('marauder-neutral');
      expect(found.stockIssues.flat()).toEqual([]);
      expect(found.stockBacks.flat()).toEqual([]);
      expect(found.record.stockPieces).toBeUndefined();
    }
    expect(canFitStockAdjustment(body)).toBe(false);
    for (const { id: variant, roster } of stock) {
      expect(
        weaponSizeFailures({
          variant,
          table: studio.record.table,
          boardTable: board.record.table,
          loadout: roster.loadout,
          tonnage: body.tonnage,
        }),
      ).toEqual([]);
    }
  },
  240_000,
);

for (const level of LEVELS) {
  itWithModels(
    'gives each custom gun a clear point on the Marauder on ' + level,
    async () => {
      const {
        body,
        [level]: {
          record: { table },
          surfaces,
        },
      } = await measured();
      const verifier = createGalleryVerifier(
        surfaces,
        table,
        level,
        body.tonnage,
      );
      function check(location: L, names: string[], rear = false) {
        const loadout = mounts(location, names, rear);
        const issues = verifier.checkLoadout(loadout);
        expect({ location, names, rear, issues }).toEqual({
          location,
          names,
          rear,
          issues: [],
        });
      }
      const arms = [L.LEFT_ARM, L.RIGHT_ARM];
      const sides = [L.LEFT_TORSO, L.RIGHT_TORSO];
      const small = ['Medium Laser', 'Machine Gun', 'SRM 2', 'SRM 4'];
      const mixed = ['Medium Laser', 'SRM 4', 'Machine Gun'];
      for (const name of small) check(L.HEAD, [name]);
      for (const location of [
        L.CENTER_TORSO,
        L.LEFT_LEG,
        L.RIGHT_LEG,
        ...arms,
        ...sides,
      ]) {
        for (const name of small) {
          check(location, [name]);
          check(location, [name, name]);
        }
        check(location, mixed.slice(0, 2));
        check(location, mixed.slice(0, 2).reverse());
      }
      for (const location of [...arms, ...sides]) {
        for (const name of [
          'Large Laser',
          'PPC',
          'AC/5',
          'SRM 6',
          'LRM 10',
          'LRM 20',
          'MRM 30',
        ]) {
          check(location, [name]);
          check(location, [name, name]);
        }
        for (const name of [...small, 'Large Laser', 'LRM 10'])
          check(location, [name, name, name]);
        check(location, mixed);
        check(location, [...mixed].reverse());
        if (sides.includes(location)) {
          for (const name of [...small, 'Large Laser', 'LRM 10', 'PPC'])
            check(location, [name, name, name, name]);
          check(location, ['PPC', 'PPC', 'PPC']);
          check(location, ['AC/5', 'AC/5', 'AC/5']);
        }
      }
      for (const location of [L.CENTER_TORSO, ...sides])
        check(location, ['Medium Laser', 'Medium Laser'], true);
    },
    240_000,
  );
}

itWithModels(
  'fills every open slot with a full-size Medium Laser, separately and together',
  async () => {
    const { body, studio, board } = await measured();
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
    const batteries = sections.map(([location, count]) =>
      mounts(location, Array<string>(count).fill('Medium Laser')),
    );
    const loadout = batteries.flat();
    expect(loadout).toHaveLength(47);
    for (const level of LEVELS) {
      const {
        record: { table },
        surfaces,
      } = level === MountLevel.Studio ? studio : board;
      const verifier = createGalleryVerifier(
        surfaces,
        table,
        level,
        body.tonnage,
      );
      expect(verifier.checkLoadout(loadout)).toEqual([]);
      for (const guns of batteries)
        for (let count = 1; count <= guns.length; count++)
          expect(verifier.checkLoadout(guns.slice(0, count))).toEqual([]);
    }
    expect(
      weaponSizeFailures({
        variant: 'custom-marauder-47-medium-lasers',
        table: studio.record.table,
        boardTable: board.record.table,
        loadout,
        tonnage: body.tonnage,
      }),
    ).toEqual([]);
  },
  240_000,
);
