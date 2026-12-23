/**
 * Every Clint shows all its guns: the second gun of an arm lies on top of the
 * gun arm, the second one of a side torso stands under the first. Custom
 * loadouts have the same points on both sides.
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
import { gunExtents } from '@/components/gameplay/miniatureAssets/weaponSize';
import {
  type IHardpoint,
  type ISeatHardpoint,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import { measureLevel } from '../gallery/measure';
import { createGalleryVerifier } from '../gallery/verify';
import {
  exactGalleryPrint,
  galleryPrintFixture,
} from './galleryPrint.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

/** The body is listed by its reference design, the print by its own. */
const BODY = 'clint-clnt-1-2r';
const id = 'clint-clnt-2-3t';
const TONNAGE = 40;
/** The guns which had no place before, and the points they stand on now. */
const SECOND: Readonly<Record<string, readonly string[]>> = {
  'clint-clnt-2-4t': ['ra-over=autocannon.s1.r2'],
  'clint-clnt-5u': ['lt-lower=laser.er.s2'],
  'clint-clnt-6s': ['lt-lower=laser.er.s2', 'ra-over=laser.er.s3'],
};
const PLACES = [
  [L.LEFT_ARM, 'la'],
  [L.RIGHT_ARM, 'ra'],
  [L.LEFT_TORSO, 'lt'],
  [L.RIGHT_TORSO, 'rt'],
] as const;
/** Two in one place, small to large. */
const PAIRS = [
  ['Small Laser', 'Machine Gun'],
  ['Medium Laser', 'Medium Laser'],
  ['ER Large Laser', 'ER Large Laser'],
  ['AC/10', 'Medium Pulse Laser'],
  ['PPC', 'PPC'],
  ['AC/2', 'Gauss Rifle'],
  ['Medium Laser', 'LRM 20'],
  ['ER PPC', 'SRM 6'],
  ['SRM 2', 'SRM 2'],
  ['LRM 15', 'LRM 15'],
  ['ATM 12', 'SRM 4'],
  ['MRM 30', 'LRM 5'],
];

const load = galleryPrintFixture(BODY);
async function measure() {
  const { body } = exactGalleryPrint(BODY).job;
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
  return { stock, [MountLevel.Studio]: studio, [MountLevel.Board]: board };
}
let cached: ReturnType<typeof measure> | undefined;
const measured = () => (cached ??= measure());

const mount = (location: L, name: string, index: number): IMiniatureMount => ({
  instanceId: `${location}:${index}:${name}`,
  equipmentId: name,
  name,
  location,
  isRearMounted: false,
});

for (const level of LEVELS) {
  itWithModels(
    'shows every gun of every stock Clint on ' + level,
    async () => {
      const { stock, [level]: found } = await measured();
      const { table } = found.record;
      expect(stock).toHaveLength(10);
      expect(found.stockIssues).toEqual(stock.map(() => []));
      expect(found.stockBacks).toEqual(stock.map(() => []));
      const verifier = createGalleryVerifier(
        found.surfaces,
        table,
        level,
        TONNAGE,
      );
      expect(verifier.checkSections()).toEqual([]);
      const extra = new Set(
        table.hardpoints.filter((s) => s.extraPoint).map((s) => s.id),
      );
      for (const { id: variant, roster } of stock) {
        const { placements, leftOff } = assembleCustomMount({
          assetId: id,
          level,
          bodySurfaces: [],
          table,
          loadout: roster.loadout,
          tonnage: TONNAGE,
        });
        expect(leftOff).toEqual([]);
        const second = placements
          .filter((p) => extra.has(p.hardpointId))
          .map((p) => p.hardpointId + '=' + p.style)
          .sort();
        expect([variant, second]).toEqual([variant, SECOND[variant] ?? []]);
      }
    },
    240_000,
  );

  itWithModels(
    'lays the second gun of the gun arm on it, in line with the first, on ' +
      level,
    async () => {
      const { [level]: found } = await measured();
      const seats = new Map<string, IHardpoint>(
        found.record.table.hardpoints.map((s) => [s.id, s]),
      );
      const bore = seats.get('ra-front') as ISeatHardpoint;
      const over = seats.get('ra-over') as ISeatHardpoint;
      const { rest } = bore.anchor;
      expect(over.anchor.rest.forward).toEqual(rest.forward);
      for (const style of ['autocannon.s1.r2', 'laser.er.s3'] as const) {
        const sizing = { tonnage: TONNAGE, chassisId: id };
        const [first, second] = [bore, over].map((seat) =>
          groupBounds(
            seatHardware(seat, [style], level, sizing).weapons[0],
            seat.group,
          ),
        );
        const size = gunExtents(style, level, { tonnage: TONNAGE });
        // The arm points about one degree down, so its height is a little more.
        expect(second.hi[0] - second.lo[0]).toBeCloseTo(size.width, 3);
        expect(second.hi[2] - second.lo[2]).toBeGreaterThan(size.height);
        const middle = (b: typeof first) => (b.lo[0] + b.hi[0]) / 2;
        expect(Math.abs(middle(second) - middle(first))).toBeLessThan(0.05);
        // One muzzle plane, and one gun clear above the other.
        expect(Math.abs(second.hi[1] - first.hi[1])).toBeLessThan(0.1);
        expect(second.lo[2]).toBeGreaterThan(first.hi[2]);
      }
    },
    240_000,
  );

  itWithModels(
    'holds two custom guns of any size in each arm and side torso on ' + level,
    async () => {
      const { stock, [level]: found } = await measured();
      const { table } = found.record;
      const verifier = createGalleryVerifier(
        found.surfaces,
        table,
        level,
        TONNAGE,
      );
      const { loadout } = stock.find((s) => s.id === id)!.roster;
      for (const [location, prefix] of PLACES)
        for (const [a, b] of PAIRS)
          for (const names of [
            [a, b],
            [b, a],
          ]) {
            const pair = names.map((name, i) => mount(location, name, i));
            const rest = loadout.filter((m) => m.location !== location);
            const label = prefix + ' ' + names.join(' + ');
            expect([label, verifier.checkLoadout([...rest, ...pair])]).toEqual([
              label,
              [],
            ]);
          }
    },
    240_000,
  );

  itWithModels(
    'mirrors the points of the two side torsos on ' + level,
    async () => {
      const { [level]: found } = await measured();
      const at = (seat: string) =>
        (
          found.record.table.hardpoints.find(
            (s) => s.id === seat,
          ) as ISeatHardpoint
        ).anchor.rest.origin;
      // The middle of the print is 0.3 beside the zero line.
      for (const point of ['lower', 'top']) {
        const [left, right] = [at('lt-' + point), at('rt-' + point)];
        expect(left[0] + right[0]).toBeCloseTo(0.6, 3);
        expect(left.slice(1)).toEqual(right.slice(1));
      }
      expect(at('rt-front')[2]).toBeCloseTo(at('lt-front')[2], 3);
      expect(at('hd-front')[0]).toBeCloseTo(0.3, 3);
    },
    240_000,
  );
}
