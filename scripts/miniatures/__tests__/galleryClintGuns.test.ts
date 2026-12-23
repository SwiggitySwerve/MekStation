/**
 * Stock Clint outlets and the extra forearm, chest and roof mounts.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureMount } from '@/components/gameplay/miniatureWorkshop/loadout/types';

import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { assembleCustomMount } from '@/components/gameplay/miniatureAssets/assembleCustomMount';
import { seatHardware } from '@/components/gameplay/miniatureAssets/seatHardware';
import { groupBounds } from '@/components/gameplay/miniatureAssets/surfaces';
import {
  LEVELS,
  MountLevel,
  transformByFrame,
} from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { gunExtents } from '@/components/gameplay/miniatureAssets/weaponSize';
import { invertFrame } from '@/components/gameplay/miniatureHierarchy/frames';
import {
  type IHardpoint,
  type ISeatHardpoint,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import { hangingBacks } from '../gallery/gunBacks';
import { measureLevel } from '../gallery/measure';
import { createGalleryVerifier } from '../gallery/verify';
import { contactPoints, meshTree } from '../mounts/checks';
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
  'clint-clnt-2-4t': ['ra-side=autocannon.s1.r2'],
  'clint-clnt-5u': ['lt-lower=laser.er.s2'],
  'clint-clnt-6s': ['lt-lower=laser.er.s2', 'ra-side=laser.er.s3'],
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
    'keeps the second gun parallel to the bore and outside the raised strip on ' +
      level,
    async () => {
      const { [level]: found } = await measured();
      const seats = new Map<string, IHardpoint>(
        found.record.table.hardpoints.map((s) => [s.id, s]),
      );
      const bore = seats.get('ra-front') as ISeatHardpoint;
      const side = seats.get('ra-side') as ISeatHardpoint;
      const { rest } = side.anchor;
      expect(rest.forward).toEqual(bore.anchor.rest.forward);
      expect(rest.scale).toBe(1);
      expect(rest.origin[0]).toBeCloseTo(14.56, 2);
      // The outer face follows the bore down the length of the sleeve.
      const boreFrame = invertFrame({ ...bore.anchor.rest, scale: 1 });
      for (const style of ['autocannon.s1.r2', 'laser.er.s3'] as const) {
        const sizing = { tonnage: TONNAGE, chassisId: id };
        const gun = seatHardware(side, [style], level, sizing).weapons[0];
        const { lo, hi } = groupBounds(
          transformByFrame(gun, boreFrame),
          side.group,
        );
        const size = gunExtents(style, level, sizing);
        expect(lo[0]).toBeCloseTo(2, 2);
        expect((lo[2] + hi[2]) / 2).toBeCloseTo(0, 2);
        expect(hi[0] - lo[0]).toBeCloseTo(size.width, 3);
        expect(hi[1] - lo[1]).toBeCloseTo(size.length, 3);
        expect(hi[2] - lo[2]).toBeCloseTo(size.height, 3);
      }
    },
    240_000,
  );

  for (const [prefix, location] of [
    ['lt', L.LEFT_TORSO],
    ['rt', L.RIGHT_TORSO],
  ] as const) {
    for (const [name, style] of [
      ['MRM 30', 'missile.mrm.s3.r30'],
      ['MRM 40', 'missile.mrm.s3.r40'],
    ] as const) {
      itWithModels(
        'keeps a full ' +
          name +
          ' on the ' +
          prefix +
          ' roof clear of the head on ' +
          level,
        async () => {
          const { [level]: found } = await measured();
          const { table } = found.record;
          const seat = table.hardpoints.find(
            (s) => s.id === prefix + '-top',
          ) as ISeatHardpoint;
          const cut = table.sectionCuts!.find((c) => c.section === S.HEAD)!;
          const body = meshTree(
            found.surfaces.filter((s) => s.group === G.Upper),
          );
          const loadout = [
            mount(L.CENTER_TORSO, 'Medium Laser', 0),
            mount(location, name, 1),
          ];
          const { placements } = assembleCustomMount({
            assetId: id,
            level,
            table,
            loadout,
            bodySurfaces: [],
            tonnage: TONNAGE,
          });
          expect(placements).toContainEqual(
            expect.objectContaining({ hardpointId: seat.id, style }),
          );
          const verifier = createGalleryVerifier(
            found.surfaces,
            table,
            level,
            TONNAGE,
          );
          expect(verifier.checkLoadout(loadout)).toEqual([]);
          const { weapons, supports } = seatHardware(seat, [style], level, {
            tonnage: TONNAGE,
            chassisId: id,
          });
          const { lo, hi } = groupBounds(
            transformByFrame(weapons[0], invertFrame(seat.anchor.rest)),
            seat.group,
          );
          const size = gunExtents(style, level, { tonnage: TONNAGE });
          expect(hi[0] - lo[0]).toBeCloseTo(size.width, 3);
          expect(hi[1] - lo[1]).toBeCloseTo(size.length, 3);
          expect(hi[2] - lo[2]).toBeCloseTo(size.height, 3);
          // A muzzle can be clear even when a rack wall cuts into the helmet.
          const contacts = contactPoints(
            meshTree([...weapons[0], ...supports]),
            body,
          );
          expect(contacts.length).toBeGreaterThan(0);
          expect(Math.max(...contacts.map((p) => p.z))).toBeLessThan(
            cut.plane.point[2],
          );
        },
        240_000,
      );
    }
  }

  for (const location of [L.CENTER_TORSO, L.LEFT_LEG, L.RIGHT_LEG]) {
    itWithModels(
      'holds two one-slot guns on the ' + location + ' on ' + level,
      async () => {
        const { [level]: found } = await measured();
        const verifier = createGalleryVerifier(
          found.surfaces,
          found.record.table,
          level,
          TONNAGE,
        );
        for (const name of [
          'Small Laser',
          'Medium Laser',
          'ER Medium Laser',
          'Machine Gun',
          'SRM 2',
          'SRM 4',
        ]) {
          const pair = [mount(location, name, 0), mount(location, name, 1)];
          expect([name, verifier.checkLoadout(pair)]).toEqual([name, []]);
        }
      },
      240_000,
    );
  }

  for (const [location] of PLACES) {
    itWithModels(
      'gives three ordinary guns distinct mounts on the ' +
        location +
        ' on ' +
        level,
      async () => {
        const { [level]: found } = await measured();
        const { table } = found.record;
        const verifier = createGalleryVerifier(
          found.surfaces,
          table,
          level,
          TONNAGE,
        );
        const names = [
          'Medium Laser',
          'Machine Gun',
          'SRM 2',
          'SRM 4',
          'Large Laser',
          'LRM 10',
        ];
        if (location === L.LEFT_TORSO || location === L.RIGHT_TORSO)
          names.push('PPC', 'AC/5');
        for (const name of names) {
          const loadout = [0, 1, 2].map((i) => mount(location, name, i));
          const { placements } = assembleCustomMount({
            assetId: id,
            level,
            bodySurfaces: [],
            table,
            loadout,
            tonnage: TONNAGE,
          });
          expect([name, verifier.checkLoadout(loadout)]).toEqual([name, []]);
          expect(new Set(placements.map((p) => p.hardpointId)).size).toBe(3);
        }
      },
      240_000,
    );
  }

  itWithModels(
    'rests the lower right chest gun on its own plate on ' + level,
    async () => {
      const { [level]: found } = await measured();
      const pairs = ['Medium Laser', 'PPC'].map((name) => [
        mount(L.RIGHT_TORSO, name, 0),
        mount(L.RIGHT_TORSO, name, 1),
      ]);
      expect(
        hangingBacks(found.record.table, pairs, {
          body: found.surfaces,
          level,
          tonnage: TONNAGE,
        }),
      ).toEqual([[], []]);
    },
    240_000,
  );

  for (const [location, a, b] of [
    [L.LEFT_TORSO, 'ER Medium Laser', 'MRM 40'],
    [L.RIGHT_TORSO, 'SRM 2', 'MRM 40'],
    [L.LEFT_ARM, 'ER Medium Laser', 'Binary Laser (Blazer) Cannon'],
    [L.LEFT_ARM, 'Medium Laser', 'Extended LRM 15'],
    [L.LEFT_ARM, 'SRM 2', 'Extended LRM 20'],
    [L.LEFT_ARM, 'Heavy Flamer', 'MRM 30'],
    [L.RIGHT_ARM, 'Heavy PPC', 'Mech Mortar 1'],
  ] as const) {
    itWithModels(
      'supports and separates ' +
        a +
        ' and ' +
        b +
        ' on the ' +
        location +
        ' on ' +
        level,
      async () => {
        const { [level]: found } = await measured();
        const verifier = createGalleryVerifier(
          found.surfaces,
          found.record.table,
          level,
          TONNAGE,
        );
        const pair = [mount(location, a, 0), mount(location, b, 1)];
        expect(verifier.checkLoadout(pair)).toEqual([]);
        expect(verifier.checkLoadout(pair.reverse())).toEqual([]);
      },
      240_000,
    );
  }

  itWithModels(
    'holds representative gun pairs in each arm and side torso on ' + level,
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
    'mirrors the roof and shin points on ' + level,
    async () => {
      const { [level]: found } = await measured();
      const at = (seat: string) =>
        (
          found.record.table.hardpoints.find(
            (s) => s.id === seat,
          ) as ISeatHardpoint
        ).anchor.rest.origin;
      // The middle of the print is 0.3 beside the zero line.
      for (const [left, right] of [
        [at('lt-top'), at('rt-top')],
        [at('ll-lower'), at('rl-lower')],
      ]) {
        expect(left[0] + right[0]).toBeCloseTo(0.6, 3);
        expect(left.slice(1)).toEqual(right.slice(1));
      }
      expect(at('rt-front')[2]).toBeCloseTo(at('lt-front')[2], 3);
      expect(at('hd-front')[0]).toBeCloseTo(0.3, 3);
    },
    240_000,
  );
}
