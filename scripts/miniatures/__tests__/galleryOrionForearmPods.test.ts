/**
 * The Orion's launchers on its real body. Those of the arms lie beside and on
 * top of the forearms, on stock and custom builds alike, at full size and on
 * the armor. Those of the left torso stand on its two printed bays. Every
 * section has a place for each of its open slots.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { IMiniatureMount } from '@/components/gameplay/miniatureWorkshop/loadout/types';

import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { assembleCustomMount } from '@/components/gameplay/miniatureAssets/assembleCustomMount';
import { seatHardware } from '@/components/gameplay/miniatureAssets/seatHardware';
import { groupBounds } from '@/components/gameplay/miniatureAssets/surfaces';
import {
  LEVELS,
  MountLevel,
} from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { isLauncherStyle } from '@/components/gameplay/miniatureAssets/weapons/layout';
import { gunExtents } from '@/components/gameplay/miniatureAssets/weaponSize';
import {
  GunSide,
  type ISeatHardpoint,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import {
  sectionSubtree,
  SectionId as S,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { isArmLocation } from '@/types/construction/mechConfigHelpers';

import { measureLevel } from '../gallery/measure';
import { createGalleryVerifier } from '../gallery/verify';
import {
  exactGalleryPrint,
  galleryPrintFixture,
} from './galleryPrint.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const id = 'orion-on1-k';
/** The mech's tonnage sets every gun's size. */
const TONNAGE = 75;
const ARMS = [
  [L.LEFT_ARM, S.LEFT_FOREARM, 'la'],
  [L.RIGHT_ARM, S.RIGHT_FOREARM, 'ra'],
] as const;
/** Racks of every width, height and length the table has. */
const RACKS = [
  'SRM 2',
  'SRM 6',
  'LRM 5',
  'LRM 20',
  'Extended LRM 20',
  'MRM 10',
  'MRM 30',
  'MRM 40',
  'ATM 12',
  'Thunderbolt 5',
  'Rocket Launcher 10',
];
/** Two in one arm: the widest and tallest that fit its slots. */
const PAIRS = [
  ['SRM 2', 'SRM 2'],
  ['LRM 20', 'LRM 20'],
  ['MRM 30', 'MRM 30'],
  ['ATM 12', 'ATM 12'],
  ['ATM 12', 'MRM 30'],
  ['MRM 40', 'LRM 15'],
  ['MRM 40', 'MRM 20'],
];

/** Slots left for guns in each section of a standard mech. */
const OPEN_SLOTS = [
  [L.HEAD, 1],
  [L.CENTER_TORSO, 2],
  [L.LEFT_LEG, 2],
  [L.RIGHT_LEG, 2],
  [L.LEFT_ARM, 8],
  [L.RIGHT_ARM, 8],
  [L.LEFT_TORSO, 12],
  [L.RIGHT_TORSO, 12],
] as const;
/** The guns most builds use, with their slots. */
const ORDINARY = [
  ['Medium Laser', 1],
  ['Machine Gun', 1],
  ['SRM 2', 1],
  ['SRM 4', 1],
  ['Large Laser', 2],
  ['LRM 10', 2],
  ['PPC', 3],
  ['AC/5', 4],
] as const;
/** Launchers which share one side torso, some beside lasers. */
const LAUNCHER_SETS = [
  ['SRM 4', 'SRM 4', 'SRM 4', 'SRM 4'],
  ['SRM 4', 'SRM 4', 'SRM 4', 'SRM 6'],
  ['SRM 4', 'SRM 4', 'SRM 4', 'LRM 10'],
  ['LRM 10', 'LRM 10', 'LRM 10', 'LRM 10'],
  ['LRM 15', 'LRM 15', 'LRM 15'],
  ['Medium Laser', 'SRM 2', 'SRM 2', 'LRM 10'],
  ['Medium Laser', 'Medium Laser', 'SRM 4', 'LRM 15'],
];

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

type Point = readonly number[];
/** The outermost body point under a box, along `axis`. A sampled ray can
 * pass beside a ridge, so clip the triangles instead. */
function skin(
  surfaces: readonly IMiniatureSurface[],
  axis: number,
  sign: number,
  lo: Point,
  hi: Point,
): number {
  const clip = (points: Point[], d: number, s: number, bound: number) =>
    points.flatMap((p, i) => {
      const q = points[(i + 1) % points.length];
      const [a, b] = [s * (p[d] - bound), s * (q[d] - bound)];
      const cut = p.map((v, k) => v + ((q[k] - v) * a) / (a - b));
      return [...(a >= 0 ? [p] : []), ...(a >= 0 !== b >= 0 ? [cut] : [])];
    });
  let best = -Infinity;
  for (const { group, positions, indices } of surfaces) {
    if (group !== G.Upper) continue;
    for (let t = 0; t < indices.length; t += 3) {
      let points: Point[] = [0, 1, 2].map((k) =>
        [0, 1, 2].map((d) => positions[indices[t + k] * 3 + d]),
      );
      for (const d of [0, 1, 2].filter((d) => d !== axis)) {
        points = clip(points, d, 1, lo[d]);
        points = clip(points, d, -1, hi[d]);
      }
      // The other arm and the torso lie on the far side of the gun's face.
      points = clip(points, 0, Math.sign(lo[0]), Math.sign(lo[0]) * 13);
      for (const p of points) best = Math.max(best, sign * p[axis]);
    }
  }
  return best;
}

for (const level of LEVELS) {
  itWithModels(
    'shows every gun of every stock Orion, each arm launcher beside its forearm on ' +
      level,
    async () => {
      const { stock, [level]: found } = await measured();
      const { table } = found.record;
      expect(stock).toHaveLength(22);
      expect(found.stockIssues).toEqual(stock.map(() => []));
      expect(found.stockBacks).toEqual(stock.map(() => []));
      const verifier = createGalleryVerifier(
        found.surfaces,
        table,
        level,
        TONNAGE,
      );
      expect(verifier.checkSections()).toEqual([]);
      let racks = 0;
      for (const { roster } of stock) {
        const { placements, leftOff } = assembleCustomMount({
          assetId: id,
          level,
          bodySurfaces: [],
          table,
          loadout: roster.loadout,
          tonnage: TONNAGE,
        });
        expect(leftOff).toEqual([]);
        for (const [location, section, arm] of ARMS)
          for (const p of placements) {
            const gun = roster.loadout.find(
              (m) => m.instanceId === p.instanceId,
            )!;
            if (gun.location !== location) continue;
            const rack = isLauncherStyle(p.style);
            racks += Number(rack);
            expect(p.hardpointId).toBe(arm + (rack ? '-side' : '-front'));
            expect(p.section).toBe(section);
          }
      }
      expect(racks).toBe(16);
    },
    240_000,
  );

  itWithModels(
    'lays custom launchers of any size on the armor of either forearm on ' +
      level,
    async () => {
      const { [level]: found } = await measured();
      const { surfaces, record } = found;
      const { table } = record;
      const verifier = createGalleryVerifier(surfaces, table, level, TONNAGE);
      const seats = new Map(
        table.hardpoints.map((s) => [s.id, s as ISeatHardpoint]),
      );
      for (const [location, , arm] of ARMS) {
        const wrist = seats.get(arm + '-front')!;
        const builds = [
          ...RACKS.flatMap((name) => [[name], [name, 'Medium Laser']]),
          ...PAIRS.flatMap(([a, b]) => [
            [a, b],
            [b, a, 'Medium Laser'],
          ]),
        ];
        for (const names of builds) {
          const loadout = names.map((name, i) => mount(location, name, i));
          const label = arm + ' ' + names.join(' + ');
          expect([label, verifier.checkLoadout(loadout)]).toEqual([label, []]);
          const { placements } = assembleCustomMount({
            assetId: id,
            level,
            bodySurfaces: [],
            table,
            loadout,
            tonnage: TONNAGE,
          });
          const racks = placements.filter((p) => isLauncherStyle(p.style));
          expect(racks.map((p) => p.hardpointId).sort()).toEqual(
            [arm + '-side', arm + '-top'].slice(0, racks.length),
          );
          for (const p of placements)
            if (!racks.includes(p)) expect(p.hardpointId).toBe(wrist.id);
          for (const { hardpointId, style } of racks) {
            const seat = seats.get(hardpointId)!;
            const { weapons } = seatHardware(seat, [style], level, {
              tonnage: TONNAGE,
              chassisId: id,
            });
            const { lo, hi } = groupBounds(weapons[0], seat.group);
            const size = gunExtents(style, level, { tonnage: TONNAGE });
            expect(hi[0] - lo[0]).toBeCloseTo(size.width, 3);
            expect(hi[1] - lo[1]).toBeCloseTo(size.length, 3);
            expect(hi[2] - lo[2]).toBeCloseTo(size.height, 3);
            // The face which rests on the arm: just inside its highest point.
            const top = seat.extraPoint!.side === GunSide.Bottom;
            const outward = top ? 1 : Math.sign(seat.anchor.rest.origin[0]);
            const face = top ? lo[2] : outward > 0 ? lo[0] : -hi[0];
            const deep = skin(surfaces, top ? 2 : 0, outward, lo, hi) - face;
            expect([label, hardpointId, deep > 0, deep < 0.45]).toEqual([
              label,
              hardpointId,
              true,
              true,
            ]);
            // Every muzzle is level with the end of the forearm.
            const { rest } = wrist.anchor;
            const end = rest.origin[1] + wrist.collarFront! * rest.scale;
            expect(Math.abs(hi[1] - end)).toBeLessThan(0.05);
          }
        }
      }
    },
    240_000,
  );

  itWithModels(
    'holds two launchers of any size on the left torso bays on ' + level,
    async () => {
      const { [level]: found } = await measured();
      const { surfaces, record } = found;
      const { table } = record;
      const verifier = createGalleryVerifier(surfaces, table, level, TONNAGE);
      // An MRM 40 on the lower bay is wider than the gap beside the chest.
      const names = [...RACKS, 'SRM 4', 'LRM 10', 'LRM 15', 'MML 7'].filter(
        (name) => name !== 'MRM 40',
      );
      for (const a of names)
        for (const b of names) {
          const loadout = [a, b].map((n, i) => mount(L.LEFT_TORSO, n, i));
          const label = a + ' + ' + b;
          expect([label, verifier.checkLoadout(loadout)]).toEqual([label, []]);
        }
    },
    240_000,
  );

  itWithModels(
    'holds two or three ordinary guns in every section on ' + level,
    async () => {
      const { [level]: found } = await measured();
      const { surfaces, record } = found;
      const { table } = record;
      const verifier = createGalleryVerifier(surfaces, table, level, TONNAGE);
      for (const [location, slots] of OPEN_SLOTS) {
        const most = Math.min(slots, 3);
        for (const [name, size] of ORDINARY)
          for (let count = 1; count <= most; count++) {
            if (count * size > slots) continue;
            const loadout = Array.from({ length: count }, (_, i) =>
              mount(location, name, i),
            );
            const label = `${location}: ${count} ${name}`;
            expect([label, verifier.checkLoadout(loadout)]).toEqual([
              label,
              [],
            ]);
          }
      }
    },
    240_000,
  );

  itWithModels(
    'holds a full set of launchers in each side torso on ' + level,
    async () => {
      const { [level]: found } = await measured();
      const { surfaces, record } = found;
      const { table } = record;
      const verifier = createGalleryVerifier(surfaces, table, level, TONNAGE);
      for (const location of [L.LEFT_TORSO, L.RIGHT_TORSO])
        for (const names of LAUNCHER_SETS) {
          const loadout = names.map((name, i) => mount(location, name, i));
          const label = location + ': ' + names.join(' + ');
          expect([label, verifier.checkLoadout(loadout)]).toEqual([label, []]);
        }
    },
    240_000,
  );

  itWithModels(
    'shows a medium laser for every open slot of the mech on ' + level,
    async () => {
      const { [level]: found } = await measured();
      const { surfaces, record } = found;
      const { table } = record;
      const verifier = createGalleryVerifier(surfaces, table, level, TONNAGE);
      const lasers = OPEN_SLOTS.flatMap(([location, slots]) =>
        Array.from({ length: slots }, (_, i) =>
          mount(location, 'Medium Laser', i),
        ),
      );
      expect(lasers).toHaveLength(47);
      expect(verifier.checkLoadout(lasers)).toEqual([]);
      const { placements } = assembleCustomMount({
        assetId: id,
        level,
        bodySurfaces: [],
        table,
        loadout: lasers,
        tonnage: TONNAGE,
      });
      expect(new Set(placements.map((p) => p.hardpointId)).size).toBe(47);
    },
    240_000,
  );

  itWithModels(
    'takes the launchers of a lost forearm along and leaves the rest on ' +
      level,
    async () => {
      const { [level]: found } = await measured();
      const { table } = found.record;
      const loadout = ARMS.flatMap(([location]) =>
        ['LRM 20', 'SRM 6', 'Medium Laser'].map((name, i) =>
          mount(location, name, i),
        ),
      );
      const input = {
        assetId: id,
        level,
        bodySurfaces: found.surfaces,
        table,
        loadout,
        tonnage: TONNAGE,
      };
      const whole = assembleCustomMount(input);
      expect(whole.placements).toHaveLength(6);
      for (const [section, kept] of [
        [S.LEFT_FOREARM, L.RIGHT_ARM],
        [S.LEFT_UPPER_ARM, L.RIGHT_ARM],
        [S.RIGHT_FOREARM, L.LEFT_ARM],
        [S.RIGHT_TORSO, L.LEFT_ARM],
      ] as const) {
        const omittedSections = sectionSubtree(section, table.configuration);
        const lost = assembleCustomMount({ ...input, omittedSections });
        expect(lost.placements).toEqual(
          whole.placements.filter((p) => p.instanceId.startsWith(kept)),
        );
        expect(lost.placements).toHaveLength(3);
      }
      const extra = table.hardpoints.filter(
        (s) => isArmLocation(s.location) && s.extraPoint,
      );
      // One place for each of the eight open slots; the wrist is the first.
      for (const [location] of ARMS)
        expect(extra.filter((s) => s.location === location)).toHaveLength(7);
    },
    240_000,
  );
}
