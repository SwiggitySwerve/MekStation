/**
 * Cross-check custom swaps against the actual seat recipes used by the
 * offline builder. The isolated hardware makes depth errors visible even
 * when a front view would hide them.
 * @spec openspec/changes/artist-model-hotswap-no-procedural-fallback/specs/unit-sprite-system/spec.md
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { assembleCustomMount } from '@/components/gameplay/miniatureAssets/assembleCustomMount';
import { seatHardware } from '@/components/gameplay/miniatureAssets/seatHardware';
import { merge } from '@/components/gameplay/miniatureAssets/surfaces';
import { gunFactors } from '@/components/gameplay/miniatureAssets/weaponSize';
import {
  applyFrame,
  IDENTITY_FRAME,
  invertFrame,
} from '@/components/gameplay/miniatureHierarchy/frames';
import { HardpointAnchorKind } from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { PREPARED_HARDPOINTS } from '@/components/gameplay/miniatureHierarchy/preparedHardpointRegistry';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import { placeSeatPiecesAtRest } from '../mounts/assemble';
import { readBodyRecipes } from '../mounts/bodies';
import { LEVELS } from '../mounts/geometry';
import {
  buildPreparedHardpointTables,
  readBodyCuts,
  readSeatSections,
} from '../mounts/hardpoints';
import {
  bay,
  expectOpenTubes,
  frameOf,
  seatPoints,
  type Surfaces,
} from './openTubes.test-support';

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

  it('can still split a Butterbee pod face when no side bracket is available', () => {
    const style = 'missile.srm.s1.r6';
    const arms = [
      { id: 'left-pod', location: L.LEFT_ARM },
      { id: 'right-pod', location: L.RIGHT_ARM },
    ];
    const loadout = arms.flatMap(({ location }) =>
      [0, 1].map((i) => weapon(location, 'SRM 6', i)),
    );
    const table = {
      ...pod,
      hardpoints: pod.hardpoints.filter((s) => s.podFace),
    };
    const result = assembleCustomMount({ ...input, table, loadout });
    expect(result.leftOff).toEqual([]);
    expect(result.placements.map((p) => p.hardpointId)).toEqual([
      'left-pod',
      'left-pod',
      'right-pod',
      'right-pod',
    ]);
    for (const { id } of arms) {
      const seat = pod.hardpoints.find((h) => h.id === id)!;
      const { rest } = frameOf(seat).seat.anchor;
      const width = seat.podFace!.width / 2;
      // Each launcher takes one half of the face, with six tubes of its own.
      for (const side of [-1, 1]) {
        const origin = applyFrame(rest, [(side * width) / 2, 0, 0]);
        const half = {
          ...seat,
          podFace: { ...seat.podFace!, width },
          anchor: { ...frameOf(seat).seat.anchor, rest: { ...rest, origin } },
        };
        expectOpenTubes(result.surfaces, half, style, SIZING.tonnage);
      }
      const lost = assembleCustomMount({
        ...input,
        table,
        loadout,
        omittedSections: [seat.section],
      });
      expect(lost.placements).toHaveLength(2);
      expect(lost.placements.map((p) => p.hardpointId)).not.toContain(id);
    }
  });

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
