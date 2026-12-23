/**
 * The ARC-6S and ARC-7S carry a head laser facing aft (mm-data 50f7efef,
 * data/mekfiles/meks/3085u/Phoenix/Archer ARC-6S.mtf:139-143 and
 * Archer ARC-7S.mtf:138-142, both marked "(R)"). The Archer's cockpit is
 * sunk into its torso, so the gun lies on the raised deck behind it and
 * still leaves with the head.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Ray, Vector3 } from 'three';

import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { ISeatHardpoint } from '@/components/gameplay/miniatureHierarchy/hardpoints';
import type { IMiniatureMount } from '@/components/gameplay/miniatureWorkshop/loadout/types';

import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { assembleCustomMount } from '@/components/gameplay/miniatureAssets/assembleCustomMount';
import { seatHardware } from '@/components/gameplay/miniatureAssets/seatHardware';
import {
  LEVELS,
  MountLevel,
} from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { HardpointFacing } from '@/components/gameplay/miniatureHierarchy/hardpoints';
import {
  SectionId as S,
  sectionSubtree,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import type { ISeatSample } from '../gallery/seatProjection';

import { fitArcherHeadRearSeat } from '../gallery/archerHeadRearSeat';
import { exerciseLoadout, mentions } from '../gallery/refine';
import { readGalleryRoster } from '../gallery/rosters';
import { loseSections } from '../gallery/sectionLoss';
import { createGalleryVerifier } from '../gallery/verify';
import { muzzleRays } from '../gallery/verifyClearance';
import { crosses, meshTree } from '../mounts/checks';
import { archerId, loadArcher as source } from './archerBody.test-support';
import {
  expectListedGaps,
  listedGaps,
  listedVariants,
} from './listedGaps.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

type Mesh = readonly IMiniatureSurface[];

const variants = [
  [archerId('6s'), 'ER Small Laser'],
  [archerId('7s'), 'Small Pulse Laser'],
] as const;

/** Every other seat as it was: id, section, origin, forward, up, scale. */
const SEATS = [
  ['hd-front', 'head', 0.1594, 12.5725, 37.1344, 0, 1, 0, 0, 0, 1, 0.5508],
  [
    'ct-front',
    'center-torso',
    -0.1594,
    3.9774,
    28.8469,
    0,
    1,
    0,
    0,
    0,
    1,
    1.1016,
  ],
  [
    'ct-rear',
    'center-torso',
    0.1594,
    -9.7622,
    34.2656,
    0,
    -1,
    0,
    0,
    0,
    1,
    1.1016,
  ],
  [
    'lt-front',
    'left-torso',
    -6.8531,
    1.4618,
    47.1833,
    0,
    0.9502,
    0.3117,
    0,
    -0.3117,
    0.9502,
    1.1016,
  ],
  [
    'lt-rear',
    'left-torso',
    -6.5344,
    -6.5813,
    40.3219,
    0,
    -1,
    0,
    0,
    0,
    1,
    1.1016,
  ],
  [
    'rt-front',
    'right-torso',
    7.1719,
    1.4618,
    47.1833,
    0,
    0.9502,
    0.3117,
    0,
    -0.3117,
    0.9502,
    1.1016,
  ],
  [
    'rt-rear',
    'right-torso',
    7.1719,
    -6.5813,
    40.3219,
    0,
    -1,
    0,
    0,
    0,
    1,
    1.1016,
  ],
  [
    'la-front',
    'left-forearm',
    -19.7221,
    7.0204,
    26.9133,
    -0.2929,
    0.9333,
    -0.2077,
    -0.0281,
    0.2087,
    0.9776,
    0.8519,
  ],
  [
    'ra-front',
    'right-forearm',
    19.7222,
    7.0314,
    26.9137,
    0.2929,
    0.9333,
    -0.2077,
    0.0281,
    0.2087,
    0.9776,
    0.8519,
  ],
  ['ll-front', 'left-shin', -8.1281, 5.8132, 10.6781, 0, 1, 0, 0, 0, 1, 0.7956],
  ['rl-front', 'right-shin', 8.1281, 5.7987, 10.6781, 0, 1, 0, 0, 0, 1, 0.7956],
  [
    'lt-front-2',
    'left-torso',
    -6.8531,
    5.2317,
    40.3219,
    0,
    1,
    0,
    0,
    0,
    1,
    0.8877,
  ],
  [
    'rt-front-2',
    'right-torso',
    6.8531,
    5.2133,
    40.3219,
    0,
    1,
    0,
    0,
    0,
    1,
    0.8877,
  ],
] as const;
/** Where the coarse mesh puts a seat at another depth: y, z. */
const BOARD: Readonly<Record<string, readonly [number, number]>> = {
  'hd-front': [12.5642, 37.1344],
  'ct-rear': [-9.6674, 34.2656],
  'rt-front': [1.4344, 47.2668],
  'll-front': [5.8131, 10.6781],
  'rl-front': [5.7987, 10.6781],
  'rt-front-2': [5.199, 40.3219],
};

/** Whether the ray straight out of any muzzle point meets this mesh. */
function blocked(hull: Mesh, rays: readonly Ray[]): boolean {
  const a = new Vector3(),
    b = new Vector3(),
    c = new Vector3(),
    hit = new Vector3();
  return rays.some((ray) =>
    hull.some(({ positions, indices }) => {
      for (let i = 0; i < indices.length; i += 3) {
        a.fromArray(positions, 3 * indices[i]);
        b.fromArray(positions, 3 * indices[i + 1]);
        c.fromArray(positions, 3 * indices[i + 2]);
        if (ray.intersectTriangle(a, b, c, false, hit)) return true;
      }
      return false;
    }),
  );
}

const points = (mesh: Mesh) =>
  mesh.flatMap(({ positions }) =>
    Array.from({ length: positions.length / 3 }, (_, i) => [
      positions[3 * i],
      positions[3 * i + 1],
      positions[3 * i + 2],
    ]),
  );
const range = (mesh: Mesh, axis: number) => {
  const values = points(mesh).map((p) => p[axis]);
  return [Math.min(...values), Math.max(...values)] as const;
};

/** Highest armor straight below any point of the gun's footprint. */
function deck(body: Mesh, gun: Mesh): number {
  const [x0, x1] = range(gun, 0),
    [y0, y1] = range(gun, 1);
  const tree = body.filter((s) => s.group === G.Upper);
  const down = new Vector3(0, 0, -1),
    a = new Vector3(),
    b = new Vector3(),
    c = new Vector3(),
    hit = new Vector3();
  let top = -Infinity;
  for (let x = x0; x <= x1; x += (x1 - x0) / 8)
    for (let y = y0; y <= y1; y += (y1 - y0) / 8) {
      const ray = new Ray(new Vector3(x, y, 80), down);
      for (const { positions, indices } of tree)
        for (let i = 0; i < indices.length; i += 3) {
          a.fromArray(positions, 3 * indices[i]);
          b.fromArray(positions, 3 * indices[i + 1]);
          c.fromArray(positions, 3 * indices[i + 2]);
          if (ray.intersectTriangle(a, b, c, false, hit))
            top = Math.max(top, hit.z);
        }
    }
  return top;
}

/** The assembled loadout with the meshes built for the rear head seat. */
async function fit(
  level: MountLevel,
  loadout: readonly IMiniatureMount[],
  omittedSections: readonly S[] = [],
) {
  const { body, table, record } = await source(level);
  // The mech's tonnage sets every gun's size.
  const { tonnage } = record;
  const sizing = { tonnage, chassisId: record.modelId };
  let gun: IMiniatureSurface[] = [];
  const result = assembleCustomMount(
    {
      assetId: record.modelId,
      level,
      table,
      bodySurfaces: body,
      loadout,
      omittedSections,
      tonnage,
    },
    (seat, styles, l) => {
      const hardware = seatHardware(seat, styles, l, sizing);
      if (seat.id === 'hd-rear') gun = hardware.weapons.flat();
      return hardware;
    },
  );
  const rear = result.placements.filter((p) => p.hardpointId === 'hd-rear');
  return { rear, gun, placed: result.placements };
}

async function loadoutOf(id: string) {
  return (await readGalleryRoster(id, C.BIPED)).loadout;
}

for (const level of LEVELS) {
  itWithModels(
    'lays the rear Archer head seat level on the deck and moves no other seat on ' +
      level,
    async () => {
      const { table } = await source(level);
      const seats = table.hardpoints;
      expect(seats.map((s) => s.id).sort()).toEqual(
        [...SEATS.map((s) => s[0]), 'hd-rear'].sort(),
      );
      const rear = seats.find((s) => s.id === 'hd-rear')!;
      expect(rear).toMatchObject({
        section: S.HEAD,
        location: L.HEAD,
        facing: HardpointFacing.REAR,
      });
      const { origin, forward, up, scale } = rear.anchor.rest;
      expect(forward).toEqual([0, -1, 0]);
      expect(up).toEqual([0, 0, 1]);
      expect(scale).toBe(
        seats.find((s) => s.id === 'hd-front')!.anchor.rest.scale,
      );
      expect(origin[0]).toBe(0);
      expect(origin[1]).toBe(2);
      // 47.211 on the studio mesh, 47.191 on the board mesh.
      expect(Math.abs(origin[2] - 47.2)).toBeLessThan(0.03);
      for (const [id, section, ...values] of SEATS) {
        const seat = seats.find((s) => s.id === id)!;
        const { rest } = seat.anchor;
        const expected: number[] = [...values];
        if (level === MountLevel.Board && BOARD[id])
          expected.splice(1, 2, ...BOARD[id]);
        const actual = [
          ...rest.origin,
          ...rest.forward,
          ...rest.up,
          rest.scale,
        ];
        expect([id, seat.section]).toEqual([id, section]);
        expect([id, actual]).toEqual([
          id,
          expected.map((v) => expect.closeTo(v, 3)),
        ]);
      }
    },
    600000,
  );

  for (const [id, weapon] of variants) {
    itWithModels(
      'seats the ' +
        id +
        ' rear head gun aft, clear and on the deck on ' +
        level,
      async () => {
        const { record, body, table } = await source(level);
        const loadout = await loadoutOf(id);
        const aft = loadout.filter(
          (m) => m.location === L.HEAD && m.isRearMounted,
        );
        expect(aft.map((m) => m.name)).toEqual([weapon]);
        const variant = record.variants.find((v) => v.stockId === id)!;
        // Only a listed gun may be without a place, and never the aft one.
        await expectListedGaps(record);
        expect(variant.clear).toBe(!listedVariants(record).includes(id));
        expect(variant[level]).toHaveLength(
          listedGaps(record).filter((gap) => gap.variant === id).length,
        );
        for (const issue of variant[level]) expect(issue).toMatch(/^missing:/);
        expect(variant[level]).not.toContain('missing:' + aft[0].instanceId);
        expect(mentions(variant[level], 'hd-rear')).toBe(false);

        const { rear, gun } = await fit(level, loadout);
        expect(rear.map((p) => [p.instanceId, p.section])).toEqual([
          [aft[0].instanceId, S.HEAD],
        ]);
        const seat = table.hardpoints.find((s) => s.id === 'hd-rear')!;
        const [, y, z] = seat.anchor.rest.origin;
        const rays = muzzleRays(gun, seat.anchor.rest);
        expect(rays).toHaveLength(5);
        // Straight back: centered, with its muzzle aft of the seat.
        for (const ray of rays) {
          expect(ray.direction.toArray()).toEqual([0, -1, 0]);
          expect(ray.origin.y).toBeLessThan(y);
          expect(Math.abs(ray.origin.x)).toBeLessThan(1);
        }
        const [left, right] = range(gun, 0);
        expect(left + right).toBeCloseTo(0, 2);
        expect(blocked(body, rays)).toBe(false);
        const found = createGalleryVerifier(
          body,
          table,
          level,
          record.tonnage,
        ).checkLoadout(loadout);
        expect(mentions(found, 'hd-rear')).toBe(false);
        expect(found).not.toContain('missing:' + aft[0].instanceId);
        // Let into the deck, with the whole bore above it.
        const top = deck(body, gun);
        const [floor, roof] = range(gun, 2);
        expect(crosses(meshTree(gun), meshTree(body))).toBe(true);
        expect(top - floor).toBeGreaterThan(0.02);
        expect(top - floor).toBeLessThan(0.45);
        expect(roof - top).toBeGreaterThan(0.5);
        expect(z).toBeGreaterThan(top);
      },
      600000,
    );

    itWithModels(
      'takes the ' +
        id +
        ' rear head gun with the head or center torso only on ' +
        level,
      async () => {
        const { body, table } = await source(level);
        const loadout = await loadoutOf(id);
        for (const section of [S.HEAD, S.CENTER_TORSO]) {
          const lost = sectionSubtree(section, C.BIPED);
          expect([section, (await fit(level, loadout, lost)).rear]).toEqual([
            section,
            [],
          ]);
        }
        const seat = table.hardpoints.find((s) => s.id === 'hd-rear')!;
        for (const section of [S.LEFT_TORSO, S.RIGHT_TORSO]) {
          const lost = sectionSubtree(section, C.BIPED);
          const { rear, gun } = await fit(level, loadout, lost);
          const left = loseSections(
            body,
            [section],
            table.sectionCuts!,
            C.BIPED,
          ).after;
          expect([section, rear.length]).toEqual([section, 1]);
          expect([section, crosses(meshTree(gun), meshTree(left))]).toEqual([
            section,
            true,
          ]);
          expect([
            section,
            blocked(left, muzzleRays(gun, seat.anchor.rest)),
          ]).toEqual([section, false]);
        }
      },
      600000,
    );
  }

  itWithModels(
    'stops when the wanted rear Archer head seat cannot be placed on ' + level,
    async () => {
      const { body, table, record } = await source(level);
      const verifier = createGalleryVerifier(
        body,
        table,
        level,
        record.tonnage,
      );
      const rows = [exerciseLoadout(C.BIPED, [L.HEAD])];
      const issues = rows.map((row) => verifier.checkLoadout(row));
      for (const id of ['hd-rear', 'hd-front']) {
        const short = {
          ...table,
          hardpoints: table.hardpoints.filter((s) => s.id !== id),
        };
        expect(() =>
          fitArcherHeadRearSeat(
            { table: short, issues, moved: [] },
            rows,
            [L.HEAD],
            { tonnage: record.tonnage, chassisId: table.chassisId },
            verifier,
            () => [],
          ),
        ).toThrow('Archer rear head seat: seats missing');
      }
      // A deck far above the real one, over the spot the seat really takes:
      // every seat laid on it floats and is refused.
      const checkLoadout = jest.fn(verifier.checkLoadout);
      const floating = (seat: ISeatHardpoint): ISeatSample[] => [
        {
          at: [0, 2, 60],
          pixel: 0,
          group: G.Upper,
          section: S.HEAD,
          location: seat.location,
          incidence: 1,
        },
      ];
      expect(() =>
        fitArcherHeadRearSeat(
          { table, issues, moved: [] },
          rows,
          [L.HEAD],
          { tonnage: record.tonnage, chassisId: table.chassisId },
          { ...verifier, checkLoadout },
          floating,
        ),
      ).toThrow('no clear spot on the deck');
      expect(checkLoadout).toHaveBeenCalled();
    },
    600000,
  );

  itWithModels(
    'leaves the fit alone without a rear Archer head weapon on ' + level,
    async () => {
      const { body, table, record } = await source(level);
      const verifier = createGalleryVerifier(
        body,
        table,
        level,
        record.tonnage,
      );
      const rows = [exerciseLoadout(C.BIPED), await loadoutOf(archerId('2r'))];
      const without = {
        ...table,
        hardpoints: table.hardpoints.filter((s) => s.id !== 'hd-rear'),
      };
      // The recorded rear mounts decide, whether or not the table has the seat.
      for (const given of [table, without]) {
        const before = { table: given, issues: [], moved: [] };
        for (const rear of [undefined, [], [L.CENTER_TORSO]])
          expect(
            fitArcherHeadRearSeat(
              before,
              rows,
              rear,
              { tonnage: record.tonnage, chassisId: table.chassisId },
              verifier,
              () => [],
            ),
          ).toBe(before);
      }
    },
    600000,
  );

  itWithModels(
    'draws one of two rear Archer head guns and leaves the other off on ' +
      level,
    async () => {
      const { body, table, record } = await source(level);
      const loadout = variants.map(
        ([, name], i): IMiniatureMount => ({
          location: L.HEAD,
          isRearMounted: true,
          name,
          equipmentId: name,
          instanceId: 'pair-' + i,
        }),
      );
      // One gun per connection point: the second gun of a custom build is
      // named as missing, never narrowed to share the seat.
      const { rear } = await fit(level, loadout);
      expect(rear.map((p) => p.instanceId)).toEqual(['pair-0']);
      expect(
        createGalleryVerifier(body, table, level, record.tonnage).checkLoadout(
          loadout,
        ),
      ).toContain('missing:pair-1');
    },
    600000,
  );
}
