/**
 * Cross-check custom swaps against the actual seat recipes used by the
 * offline builder. The isolated hardware makes depth errors visible even
 * when a front view would hide them.
 * @spec openspec/changes/artist-model-hotswap-no-procedural-fallback/specs/unit-sprite-system/spec.md
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { ModuleStyle } from '@/components/gameplay/miniatureAssets/weapons';

import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { assembleCustomMount } from '@/components/gameplay/miniatureAssets/assembleCustomMount';
import { seatHardware } from '@/components/gameplay/miniatureAssets/seatHardware';
import { merge } from '@/components/gameplay/miniatureAssets/surfaces';
import {
  FACE_RIM,
  launcherOpenings,
  podFaceGrid,
} from '@/components/gameplay/miniatureAssets/weapons/layout';
import { launcherRegion } from '@/components/gameplay/miniatureAssets/weapons/podCellGeometry';
import {
  cellBoreRadius,
  cellGrid,
  MIN_PITCH,
} from '@/components/gameplay/miniatureAssets/weapons/rackCells';
import { gunFactors } from '@/components/gameplay/miniatureAssets/weaponSize';
import {
  applyFrame,
  IDENTITY_FRAME,
  invertFrame,
} from '@/components/gameplay/miniatureHierarchy/frames';
import {
  HardpointAnchorKind,
  type IHardpoint,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { PREPARED_HARDPOINTS } from '@/components/gameplay/miniatureHierarchy/preparedHardpointRegistry';
import { weaponLayout } from '@/components/gameplay/miniatureHierarchy/weaponLayouts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import { readGalleryJobs } from '../gallery/inputs';
import { prepareBody } from '../gallery/prepare';
import { placeSeatPiecesAtRest } from '../mounts/assemble';
import { readBodyRecipes } from '../mounts/bodies';
import { LEVELS } from '../mounts/geometry';
import {
  buildPreparedHardpointTables,
  readBodyCuts,
  readSeatSections,
} from '../mounts/hardpoints';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const recipes = readBodyRecipes();
const catapult = recipes.find((r) => r.body.id === 'catapult-cplt-c1')!;
const pod = PREPARED_HARDPOINTS.table(catapult.body.id)!;
const panther = PREPARED_HARDPOINTS.table('panther-alley-cat-1')!;
/** The mech's tonnage sets every gun's size. */
const SIZING = { tonnage: catapult.body.tonnage };
const lrm20 = 'missile.lrm.s3.r20';
const tallHeight = 6.37;

it('limits the taller C1 plate to its two measured pods and one LRM-20', () => {
  const table = buildPreparedHardpointTables(recipes, readSeatSections()).find(
    (t) => t.chassisId === catapult.body.id,
  )!;
  const pods = table.hardpoints.filter((s) => s.podFace);
  expect(pods.map((s) => s.id).sort()).toEqual(['left-pod', 'right-pod']);
  for (const seat of pods) {
    expect(seat.weaponLayouts).toEqual([
      {
        slots: [
          {
            style: lrm20,
            frame: IDENTITY_FRAME,
            plate: { ...seat.podFace, height: tallHeight, columns: 5 },
          },
        ],
      },
    ]);
  }
});

it('rejects a custom launcher height on a seat without a pod', () => {
  const cuts = readBodyCuts();
  const id = catapult.body.id;
  const bad = {
    ...cuts,
    [id]: {
      ...cuts[id],
      podHeights: [
        { seats: ['left-torso-laser'], style: lrm20, height: tallHeight },
      ] as const,
    },
  };
  expect(() =>
    buildPreparedHardpointTables(recipes, readSeatSections(), bad),
  ).toThrow(/podHeights.*left-torso-laser.*catapult-cplt-c1/);
});

function weapon(location: L, name: string, index = 0) {
  return { location, name, equipmentId: name, instanceId: location + index };
}

type Surfaces = Readonly<ReturnType<typeof merge>>;

function frameOf(seat: IHardpoint) {
  if (seat.anchor.kind !== HardpointAnchorKind.SEAT) throw Error(seat.id);
  return { seat: { ...seat, anchor: seat.anchor }, rest: seat.anchor.rest };
}

/** Vertices in seat coordinates: x across, y out of the face, z up. */
function seatPoints({ positions: v }: Surfaces[number], seat: IHardpoint) {
  const local = invertFrame(frameOf(seat).rest);
  return Array.from({ length: v.length / 3 }, (_, i) =>
    applyFrame(local, [v[3 * i], v[3 * i + 1], v[3 * i + 2]]),
  );
}

/** Columns, tube spacing and frame of a launcher on a flat bay plate. */
function bay(seat: IHardpoint, style: ModuleStyle, tonnage: number) {
  const pod = seat.podFace!;
  expect(pod.profile).toBeUndefined();
  const plate = weaponLayout(seat.weaponLayouts, [style])?.slots[0].plate;
  const { width, height, front } = plate ?? pod;
  const n = launcherOpenings(style);
  const cols =
    plate?.columns ??
    podFaceGrid(style, launcherRegion(seat.location), width, height).columns;
  const mouth =
    gunFactors(style, { tonnage }).mouth! / frameOf(seat).rest.scale;
  const pitch = mouth / MIN_PITCH;
  const across = cols * pitch,
    up = Math.ceil(n / cols) * pitch;
  const { at, step } = cellGrid({
    n,
    cols,
    width: Math.max(width - 2 * FACE_RIM, across),
    height: Math.max(height - 2 * FACE_RIM, up),
  });
  return {
    front,
    mouth,
    // The lip radius of a tube that keeps the printed size.
    printed: cellBoreRadius(step),
    tubes: Array.from({ length: n }, (_, i) => at(i)),
    // The plate where the tubes fit, and outside the tube grid where not.
    width: Math.max(width, across + 2 * FACE_RIM),
    height: Math.max(height, up + 2 * FACE_RIM),
  };
}

/** How far out the first surface is that a ray from the front meets. */
function frontDepth(
  surfaces: Surfaces,
  seat: IHardpoint,
  x: number,
  z: number,
): number {
  let depth = -Infinity;
  for (const surface of surfaces) {
    const points = seatPoints(surface, seat);
    for (let i = 0; i < surface.indices.length; i += 3) {
      const [a, b, c] = [0, 1, 2].map((j) => points[surface.indices[i + j]]);
      const area =
        (b[0] - a[0]) * (c[2] - a[2]) - (c[0] - a[0]) * (b[2] - a[2]);
      if (Math.abs(area) < 1e-9) continue;
      const u =
        ((x - a[0]) * (c[2] - a[2]) - (c[0] - a[0]) * (z - a[2])) / area;
      const v =
        ((b[0] - a[0]) * (z - a[2]) - (x - a[0]) * (b[2] - a[2])) / area;
      if (u < -1e-6 || v < -1e-6 || u + v > 1 + 1e-6) continue;
      depth = Math.max(depth, a[1] + u * (b[1] - a[1]) + v * (c[1] - a[1]));
    }
  }
  return depth;
}

/** Nothing stands in front of a tube. Its center reads deep, and every
 * point of its opening reads no further out than the face. */
function expectOpenTubes(
  surfaces: Surfaces,
  seat: IHardpoint,
  style: ModuleStyle,
  tonnage: number,
) {
  const { front, mouth, tubes } = bay(seat, style, tonnage);
  // Steps along four spokes, closer together than a frame bar is wide.
  const spokes = [0.2, 0.4, 0.6, 0.8, 0.98].flatMap((part) => {
    const r = (part * mouth) / 2;
    return [
      [r, 0],
      [-r, 0],
      [0, r],
      [0, -r],
    ];
  });
  const blocked = tubes.flatMap(({ x, z }, tube) =>
    [[0, 0], ...spokes].flatMap(([dx, dz]) => {
      const depth = frontDepth(surfaces, seat, x + dx, z + dz);
      const limit = dx || dz ? front + 1e-4 : front - 0.05;
      return depth > -Infinity && depth <= limit
        ? []
        : [{ tube, dx, dz, depth, front }];
    }),
  );
  expect(blocked).toEqual([]);
}

describe.each(LEVELS)('prepared pod fit at %s detail', (level) => {
  const input = {
    tonnage: SIZING.tonnage,
    assetId: 'custom',
    level,
    bodySurfaces: [],
    table: pod,
  };

  const collarSeats = pod.hardpoints.filter(
    (s) => s.id.endsWith('-laser') && !s.id.includes('lower'),
  );

  it.each(['laser.s2', 'laser.s1', 'missile.srm.s1.r2'] as const)(
    'keeps a %s beyond the Catapult torso collars',
    (style) => {
      expect(collarSeats).toHaveLength(4);
      for (const seat of collarSeats) {
        const { weapons } = seatHardware(
          frameOf(seat).seat,
          [style],
          level,
          SIZING,
        );
        expect(weapons).toHaveLength(1);
        const muzzle = Math.max(
          ...weapons[0].flatMap((s) => seatPoints(s, seat).map((p) => p[1])),
        );
        // The retained artist collars extend 5.06 local units from the plug.
        expect(muzzle).toBeGreaterThan(5.06);
      }
    },
  );

  it('takes one gun on each torso point', () => {
    for (const seat of collarSeats)
      expect(() =>
        seatHardware(
          frameOf(seat).seat,
          ['laser.s2', 'laser.s2'],
          level,
          SIZING,
        ),
      ).toThrow('One gun per connection point');
  });

  it('fills both Catapult pods with the reviewed C1 LRM-15 faces, with table tubes', () => {
    const c1 = catapult.assemblies.find((a) => a.stockId === catapult.body.id)!;
    const hardware = placeSeatPiecesAtRest(
      catapult,
      level,
      c1.occupants,
    ).flatMap((s) => s.pieces.flatMap((p) => p.mesh));
    const result = assembleCustomMount({
      ...input,
      loadout: [weapon(L.LEFT_ARM, 'LRM 15'), weapon(L.RIGHT_ARM, 'LRM 15')],
    });
    expect(result.placements).toHaveLength(2);
    const bays = pod.hardpoints
      .filter((s) => s.podFace)
      .map((seat) => {
        const style = result.placements.find(
          (p) => p.hardpointId === seat.id,
        )!.style;
        return { seat, ...bay(seat, style, SIZING.tonnage) };
      });
    expect(bays).toHaveLength(2);
    // A frame rotation and the recipe's Euler rotation may produce opposite
    // signs on zero normals. Compare every component numerically, without
    // rounding or changing any stock digest.
    const expected = merge(hardware);
    expect(result.surfaces).toHaveLength(expected.length);
    let resized = 0;
    for (const [i, surface] of expected.entries()) {
      const actual = result.surfaces[i];
      expect(actual.group).toBe(surface.group);
      expect(actual.material).toBe(surface.material);
      for (const key of ['positions', 'indices', 'normals'] as const)
        expect(actual[key]).toHaveLength(surface[key].length);
      expect(actual.indices.findIndex((v, j) => v !== surface.indices[j])).toBe(
        -1,
      );
      // Only what lies inside a printed tube may differ from the stock face.
      const inTube = (from: Surfaces[number]) => {
        const views = bays.map((b) => seatPoints(from, b.seat));
        return (j: number) =>
          bays.some(({ tubes, front, printed }, n) => {
            const [u, y, w] = views[n][j];
            return (
              y > front - 2 &&
              y < front + 0.11 &&
              tubes.some(
                ({ x, z }) => Math.hypot(u - x, w - z) <= printed + 1e-4,
              )
            );
          });
      };
      const custom = inTube(actual),
        stock = inTube(surface);
      for (let j = 0; j < surface.positions.length / 3; j++) {
        if (
          ['positions', 'normals'].every((key) =>
            [0, 1, 2].every((k) => {
              const at = 3 * j + k;
              const name = key as 'positions' | 'normals';
              return actual[name][at] === surface[name][at];
            }),
          )
        )
          continue;
        expect([custom(j), stock(j)]).toEqual([true, true]);
        resized += 1;
      }
    }
    expect(resized).toBeGreaterThan(0);
    for (const { seat, tubes, front, mouth } of bays) {
      const points = result.surfaces.flatMap((s) => seatPoints(s, seat));
      for (const { x, z } of tubes) {
        const radius = Math.min(
          ...points
            .filter((p) => Math.abs(p[1] - front) < 1e-4)
            .map((p) => Math.hypot(p[0] - x, p[2] - z)),
        );
        expect(2 * radius).toBeCloseTo(mouth, 3);
      }
    }
  });

  it.each([
    { table: pod, id: 'left-pod', location: L.LEFT_ARM },
    { table: pod, id: 'right-pod', location: L.RIGHT_ARM },
    { table: panther, id: 'centre-face', location: L.CENTER_TORSO },
  ])(
    'fits launcher swaps to the measured $id plate',
    ({ table, id, location }) => {
      const seat = table.hardpoints.find((h) => h.id === id)!;
      const recipe = recipes.find((r) => r.body.id === table.chassisId)!;
      const { tonnage } = recipe.body;
      const faces = recipe.carriers
        .filter((c) => seat.allowed?.includes(c.id))
        .flatMap((c) => c.primitives)
        .filter((p) => p.kind === 'face');
      const width = Math.max(...faces.map((f) => f.width));
      const height = Math.max(...faces.map((f) => f.height));
      const front = faces[0].front;
      expect(seat.podFace).toEqual({ width, height, front });
      for (const name of ['LRM 5', 'LRM 10', 'LRM 15', 'LRM 20', 'SRM 6']) {
        const result = assembleCustomMount({
          ...input,
          tonnage,
          table: { ...table, hardpoints: [seat] },
          loadout: [weapon(location, name)],
        });
        expect(result.placements).toHaveLength(1);
        const [{ style }] = result.placements;
        expectOpenTubes(result.surfaces, seat, style, tonnage);
        const points = result.surfaces.flatMap((s) => seatPoints(s, seat));
        const frame = bay(seat, style, tonnage);
        // The LRM-20 has its own taller plate on the C1 pods.
        const tall = table === pod && name === 'LRM 20';
        for (const [axis, span] of [
          [0, frame.width],
          [2, tall ? tallHeight : frame.height],
        ] as const) {
          const coords = points.map((p) => p[axis]);
          expect(Math.min(...coords)).toBeCloseTo(-span / 2, 2);
          expect(Math.max(...coords)).toBeCloseTo(span / 2, 2);
        }
        const depths = points.map((p) => p[1]);
        expect(Math.min(...depths)).toBeLessThan(0);
        // Bevel and fastener heads may protrude just beyond the face.
        expect(Math.max(...depths)).toBeGreaterThanOrEqual(front);
        expect(Math.max(...depths)).toBeLessThan(front + 0.11);
      }
    },
  );

  it('gives the C1 LRM-20 four rows of five full-size bores and preserves shared plugs', () => {
    for (const seat of pod.hardpoints.filter((h) => h.podFace)) {
      if (seat.anchor.kind !== HardpointAnchorKind.SEAT) throw Error(seat.id);
      const hp = { ...seat, anchor: seat.anchor };
      const local = invertFrame(hp.anchor.rest);
      const { front } = hp.podFace!;
      const gun = seatHardware(hp, [lrm20], level, SIZING).weapons[0];
      const rim = gun.flatMap(({ positions: v }) =>
        Array.from({ length: v.length / 3 }, (_, i) =>
          applyFrame(local, [v[3 * i], v[3 * i + 1], v[3 * i + 2]]),
        ).filter((p) => Math.abs(p[1] - front) < 1e-5),
      );
      // Check each recessed lip at its measured center, including the
      // outer rows.
      const { mouth } = gunFactors(lrm20, SIZING);
      for (let x = -2; x <= 2; x++) {
        for (let z = -1.5; z <= 1.5; z++) {
          const radius = Math.min(
            ...rim.map(([u, , v]) =>
              Math.hypot(u - x * 1.5225, v - z * 1.5225),
            ),
          );
          expect(2 * radius * hp.anchor.rest.scale).toBeCloseTo(mouth!, 2);
        }
      }
      expect(() =>
        seatHardware(hp, [lrm20, 'missile.srm.s1.r6'], level, SIZING),
      ).toThrow('One gun per connection point');
    }
  });

  it('names the second launcher of a C1 arm and drops the first with the arm', () => {
    const left = pod.hardpoints.find((h) => h.id === 'left-pod')!;
    const table = { ...pod, hardpoints: [left] };
    const loadout = [
      weapon(L.LEFT_ARM, 'LRM 15'),
      weapon(L.LEFT_ARM, 'SRM 6', 1),
    ];
    const result = assembleCustomMount({ ...input, table, loadout });
    const [first, second] = loadout.map((m) => m.instanceId);
    expect(result.placements.map((p) => p.instanceId)).toEqual([first]);
    expect(result.leftOff).toEqual([second]);
    const alone = assembleCustomMount({
      ...input,
      table,
      loadout: [loadout[0]],
    });
    expect(result.surfaces).toEqual(alone.surfaces);
    expect(result.surfaces.length).toBeGreaterThan(0);
    const lost = assembleCustomMount({
      ...input,
      table,
      loadout,
      omittedSections: [left.section],
    });
    expect(lost.placements).toEqual([]);
    expect(lost.emptyCovers).toEqual([]);
    expect(lost.surfaces).toHaveLength(0);
  });
});

itWithModels(
  'keeps every tube of the Excalibur EXC-B1 LRM-20 open',
  async () => {
    const {
      jobs: [job],
      recipes: prints,
      directory,
    } = readGalleryJobs(['excalibur-exc-b1']);
    const { record } = await prepareBody(job, prints, directory, false);
    const { tonnage } = job.body;
    for (const level of LEVELS) {
      const { table, stockPlacements } = record.levels[level];
      const { hardpointId, style } = stockPlacements.find(
        (p) => p.style === lrm20,
      )!;
      const seat = table.hardpoints.find((s) => s.id === hardpointId)!;
      const { supports, weapons } = seatHardware(
        frameOf(seat).seat,
        [style],
        level,
        { tonnage },
      );
      const drawn = [...supports, ...weapons.flat()];
      // The tubes are taller than the printed bay, so the frame is too.
      expect(bay(seat, style, tonnage).height).toBeGreaterThan(
        seat.podFace!.height,
      );
      expectOpenTubes(drawn, seat, style, tonnage);
    }
  },
  120000,
);
