/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { assembleCustomMount } from '@/components/gameplay/miniatureAssets/assembleCustomMount';
import {
  customMountSeats,
  seatHardware,
} from '@/components/gameplay/miniatureAssets/seatHardware';
import {
  surfaceDigest,
  groupBounds,
} from '@/components/gameplay/miniatureAssets/surfaces';
import {
  LEVELS,
  sculpt,
  surfaces,
  transformByFrame,
  type MountLevel,
} from '@/components/gameplay/miniatureAssets/weaponGeometry';
import {
  sculptModule,
  type ModuleStyle,
} from '@/components/gameplay/miniatureAssets/weapons';
import {
  artistReach,
  gunExtents,
  gunFactors,
} from '@/components/gameplay/miniatureAssets/weaponSize';
import {
  applyFrame,
  invertFrame,
} from '@/components/gameplay/miniatureHierarchy/frames';
import {
  HardpointAnchorKind,
  type ISeatHardpoint,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { PREPARED_HARDPOINTS } from '@/components/gameplay/miniatureHierarchy/preparedHardpointRegistry';

import { readBodyRecipes } from '../mounts/bodies';
import { sculptPrimitives } from '../mounts/carriers';
import { crosses, meshTree } from '../mounts/checks';
import { PrimitiveKind, resolvePlacements } from '../mounts/contract';
import {
  buildPreparedHardpointTables,
  readBodyCuts,
  readSeatSections,
} from '../mounts/hardpoints';

/** The mech's tonnage sets every gun's size. */
const TONNAGE = 20;
const SIZING = { tonnage: TONNAGE };

const recipes = readBodyRecipes();
const tables = buildPreparedHardpointTables(recipes, readSeatSections());
const cuts = readBodyCuts();
function fixture(
  base: string,
  id: string,
  table = tables.find((t) => t.chassisId === base)!,
) {
  const seat = table.hardpoints.find((h) => h.id === id)!;
  if (seat.anchor.kind !== HardpointAnchorKind.SEAT)
    throw Error('No seat ' + id);
  return { ...seat, anchor: seat.anchor } as ISeatHardpoint;
}
const wasp = 'wasp-wsp-1l',
  panther = 'panther-alley-cat-1';

/** A gun alone at a seat, measured along the seat's own axes. */
function alone(seat: ISeatHardpoint, style: ModuleStyle, level: MountLevel) {
  const [weapon] = seatHardware(seat, [style], level, SIZING).weapons;
  const { lo, hi } = groupBounds(
    transformByFrame(weapon, invertFrame({ ...seat.anchor.rest, scale: 1 })),
    seat.group,
  );
  return {
    weapon,
    box: [hi[0] - lo[0], hi[2] - lo[2], hi[1] - lo[1]],
    table: gunExtents(style, level, SIZING),
  };
}

function expectTableSize({ box, table }: ReturnType<typeof alone>) {
  expect(box[0]).toBeCloseTo(table.width, 4);
  expect(box[1]).toBeCloseTo(table.height, 4);
  expect(box[2]).toBeCloseTo(table.length, 4);
}

/** The module at its table size, in body units. A gun alone on a measured
 * barrel is as long as it takes to reach `front`, the artist's muzzle. */
function tableModule(
  seat: ISeatHardpoint,
  style: ModuleStyle,
  level: MountLevel,
  front?: number,
) {
  const { across, along } = gunFactors(style, SIZING);
  const draw = (long: number) =>
    surfaces(
      sculpt(level, (f) =>
        sculptModule(
          f.map('size', ([x, y, z]) => [x * across, y * long, z * across]),
          style,
        ),
      ),
      seat.group,
    );
  const mesh = draw(along);
  if (front === undefined) return mesh;
  return draw((along * front) / groupBounds(mesh, seat.group).hi[1]);
}

describe.each(LEVELS)('carrier alignment at %s detail', (level) => {
  it.each([
    ['Rocket Launcher 20', 'rocket.s3.r20'],
    ['LRM 20', 'missile.lrm.s3.r20'],
    ['MRM 30', 'missile.mrm.s3.r30'],
  ] as const)(
    'puts one full-size %s rack on each rolled Catapult plug and leaves a third off',
    (name, style) => {
      const base = 'catapult-cplt-c1';
      const table = tables.find((t) => t.chassisId === base)!;
      for (const side of ['left', 'right']) {
        const [upper, lower] = customMountSeats(table).filter((s) =>
          s.id.startsWith(side + '-torso-'),
        );
        const fitted = assembleCustomMount({
          tonnage: TONNAGE,
          assetId: base,
          level,
          table,
          bodySurfaces: [],
          loadout: [0, 1, 2].map((i) => ({
            instanceId: String(i),
            name,
            equipmentId: name.toLowerCase().replaceAll(' ', '-'),
            location: upper.location,
          })),
        });
        expect(fitted.placements.map((p) => [p.hardpointId, p.style])).toEqual([
          [upper.id, style],
          [lower.id, style],
        ]);
        expect(fitted.leftOff).toEqual(['2']);
        const racks = [upper, lower].map((s) => alone(s, style, level));
        racks.forEach(expectTableSize);
        expect(() =>
          seatHardware(upper, [style, style], level, SIZING),
        ).toThrow('One gun per connection point: ' + upper.id);
        // Full-size racks on adjacent plugs touch. The spec has that contact
        // reported, not removed by narrowing a rack or moving a plug.
        const [a, b] = racks.map((r) => meshTree(r.weapon));
        expect(crosses(a, b)).toBe(true);
      }
    },
  );
  it('draws one full-size gun on a plug and never a shared pair', () => {
    const snap = fixture('catapult-cplt-c1', 'left-torso-laser');
    expect(() =>
      seatHardware(snap, ['laser.s2', 'laser.s2'], level, SIZING),
    ).toThrow('One gun per connection point: ' + snap.id);
    expectTableSize(alone(snap, 'laser.s2', level));
  });
  it.each([
    ['Arrow IV', 'Medium Laser', 'artillery.arrow-iv.s3', 'laser.s2'],
    ['Arrow IV', 'ER Medium Laser', 'artillery.arrow-iv.s3', 'laser.er.s2'],
    [
      'Rocket Launcher 20',
      'Rocket Launcher 20',
      'rocket.s3.r20',
      'rocket.s3.r20',
    ],
  ] as const)(
    'fits %s above %s between the Catapult torso sockets without shortening either',
    (top, bottom, first, second) => {
      const base = 'catapult-cplt-c1';
      const table = tables.find((t) => t.chassisId === base)!;
      for (const side of ['left', 'right']) {
        const a = fixture(base, side + '-torso-laser'),
          b = fixture(base, side + '-torso-lower-laser');
        const build = (names: string[]) =>
          assembleCustomMount({
            tonnage: TONNAGE,
            assetId: base,
            level,
            bodySurfaces: [],
            table: { ...table, hardpoints: [a, b] },
            loadout: names.map((name, i) => ({
              instanceId: String(i),
              name,
              equipmentId: name.toLowerCase().replaceAll(' ', '-'),
              location: a.location,
              isRearMounted: false,
            })),
          });
        const pair = build([top, bottom]);
        expect(pair.placements.map((p) => p.style)).toEqual([first, second]);
        const actual = groupBounds(pair.surfaces, a.group);
        const guns = [a, b].map((s, i) => alone(s, i ? second : first, level));
        guns.forEach(expectTableSize);
        const source = [a, b].map((s, i) =>
          groupBounds(guns[i].weapon, s.group),
        );
        expect(actual.hi[1]).toBeCloseTo(
          Math.max(...source.map((s) => s.hi[1])),
          4,
        );
        expect(actual.hi[2]).toBeCloseTo(source[0].hi[2], 4);
        expect(actual.lo[2]).toBeCloseTo(source[1].lo[2], 4);
        // At their table sizes the two touch. The spec has that contact
        // reported, not removed by narrowing a gun or moving a plug.
        const [over, under] = guns.map((g) => meshTree(g.weapon));
        expect(crosses(over, under)).toBe(true);
        const laser = build(['Medium Laser']);
        expect(surfaceDigest(laser.surfaces)).toBe(
          surfaceDigest(
            seatHardware(a, ['laser.s2'], level, SIZING).weapons[0],
          ),
        );
      }
    },
  );
  it.each([
    [wasp, 'wsp-1k', 'left-chest', ['machine-gun.s1']],
    [wasp, 'wsp-3s', 'right-elbow', ['laser.er.s2', 'laser.er.s2']],
    [wasp, 'wsp-1a', 'left-shin', ['missile.srm.s1.r2']],
    [wasp, 'wsp-1w', 'right-elbow', ['laser.s1', 'laser.s1']],
    [panther, 'pnt-12kc', 'centre-face', ['laser.s2']],
    [panther, 'pnt-13k', 'right-forearm', ['ppc.plasma.s2']],
  ] as const)(
    'matches the reviewed position, direction and depth of %s %s',
    (base, assembly, id, styles) => {
      const recipe = recipes.find((r) => r.body.id === base)!;
      const layout = resolvePlacements(
        recipe,
        recipe.assemblies.find((a) => a.id === assembly)!,
      ).filter((p) => p.mountIds.length && p.path.startsWith(id + '/'));
      expect(layout).toHaveLength(styles.length);
      // The committed table players load. A table built here would follow
      // any edit of the clearance entry that the expectation also follows.
      const seat = fixture(base, id, PREPARED_HARDPOINTS.table(base)!);
      const actual = seatHardware(seat, styles, level, SIZING);
      expect(actual.weapons).toHaveLength(styles.length);
      const { rest } = seat.anchor;
      const reach =
        styles.length === 1 ? artistReach(seat, styles[0]) : undefined;
      for (const [i, p] of layout.entries()) {
        // A named clearance moves a custom rack off the recipe's pose along
        // the slot's local Z, which the seat carries at its own scale.
        const z =
          cuts[base].slotClearances?.find(
            (c) => c.seat === id && c.style === styles[i],
          )?.z ?? 0;
        const cleared = applyFrame(rest, [0, 0, z]);
        const [x, y, depth] = p.frame.origin.map(
          (n, axis) => n + cleared[axis] - rest.origin[axis],
        );
        // The artist's muzzle, as seen from the pose along its own axis.
        const muzzle =
          reach === undefined
            ? undefined
            : applyFrame({ ...rest, scale: 1 }, [0, reach, 0]).reduce(
                (sum, v, axis) =>
                  sum + (v - [x, y, depth][axis]) * p.frame.forward[axis],
                0,
              );
        const expected = transformByFrame(
          tableModule(seat, styles[i], level, muzzle),
          { ...p.frame, origin: [x, y, depth], scale: 1 },
        );
        for (const [j, s] of expected.entries()) {
          const observed = actual.weapons[i][j];
          expect(observed.indices).toEqual(s.indices);
          expect(observed.positions).toHaveLength(s.positions.length);
          const max = (key: 'positions' | 'normals') =>
            s[key].reduce(
              (d, n, k) => Math.max(d, Math.abs(observed[key][k] - n)),
              0,
            );
          expect(max('positions')).toBeLessThan(0.00001);
          expect(max('normals')).toBeLessThan(0.00001);
        }
      }
    },
  );
  it('places a mixed Panther launcher and laser in their own halves regardless of incoming order', () => {
    const seat = fixture(panther, 'centre-face');
    const styles: ModuleStyle[] = ['pulse.s2', 'streak.srm.s1.r4'];
    const a = seatHardware(seat, styles, level, SIZING);
    const b = seatHardware(seat, styles.slice().reverse(), level, SIZING);
    expect(a.weapons.map(surfaceDigest)).toEqual(
      b.weapons.map(surfaceDigest).reverse(),
    );
    const bounds = a.weapons.map((g) =>
      groupBounds(
        transformByFrame(g, invertFrame(seat.anchor.rest)),
        seat.group,
      ),
    );
    expect(bounds[0].hi[0]).toBeLessThan(0);
    expect(bounds[1].lo[0]).toBeGreaterThan(bounds[0].hi[0]);
    expect(bounds[1].hi[0]).toBeCloseTo(0.6 + 1.55 / 2, 2);
    // The screws and lintels sit proud of the tube mouths. Compare the
    // actual face and emitter vertices to the stock recipe, including depth.
    const recipe = recipes.find((r) => r.body.id === panther)!;
    const placements = resolvePlacements(
      recipe,
      recipe.assemblies.find((p) => p.id === 'pnt-12a')!,
    );
    for (const [i, style] of styles.entries()) {
      const p = placements.find((p) => p.module === style)!;
      const ref = surfaces(
        sculpt(level, (f) => {
          if (!p.carrier) return sculptModule(f, style);
          const housing = recipe.carriers.find((c) => c.id === p.carrier)!;
          sculptPrimitives(
            f,
            housing.primitives.filter((t) => t.kind === PrimitiveKind.Face),
          );
        }),
        seat.group,
      );
      const expected = transformByFrame(ref, p.frame);
      expect(a.weapons[i]).toHaveLength(expected.length);
      for (const [j, s] of expected.entries()) {
        const observed = a.weapons[i][j];
        expect(observed.indices).toEqual(s.indices);
        expect(observed.positions).toHaveLength(s.positions.length);
        expect(
          s.positions.reduce(
            (d, n, k) => Math.max(d, Math.abs(observed.positions[k] - n)),
            0,
          ),
        ).toBeLessThan(0.00001);
      }
    }
  });
  it('keeps both Streak launchers below the paired seeker heads on the PNT-16K', () => {
    const seat = fixture(panther, 'centre-face');
    const { weapons, supports } = seatHardware(
      seat,
      ['streak.srm.s1.r4', 'streak.srm.s1.r4'],
      level,
      SIZING,
    );
    expect(weapons).toHaveLength(2);
    expect(crosses(meshTree(weapons[0]), meshTree(weapons[1]))).toBe(false);
    for (const [i, mesh] of weapons.entries()) {
      const { lo, hi } = groupBounds(
        transformByFrame(mesh, invertFrame(seat.anchor.rest)),
        seat.group,
      );
      expect((hi[0] + lo[0]) / 2).toBeCloseTo(i ? 0.7 : -0.7, 4);
      expect((hi[2] + lo[2]) / 2).toBeCloseTo(-0.35, 3);
      expect(hi[2] - lo[2]).toBeCloseTo(1.4, 2);
    }
    const plate = groupBounds(
      transformByFrame(supports, invertFrame(seat.anchor.rest)),
      seat.group,
    );
    expect(plate.hi[2]).toBeCloseTo(1.05, 3);
    expect(plate.lo[2]).toBeCloseTo(0.35, 3);
  });
  it('bridges twin elbow guns to the bearing and separates every Wasp pair while preserving stock depth', () => {
    const row = tables.find((t) => t.chassisId === wasp)!;
    let tested = 0;
    const problems: string[] = [];
    for (const hp of row.hardpoints) {
      for (const layout of hp.weaponLayouts ?? []) {
        if (layout.slots.length !== 2) continue;
        const seat = fixture(wasp, hp.id);
        const styles = layout.slots.map((s) => s.style);
        const { supports, weapons } = seatHardware(seat, styles, level, SIZING);
        const pair = weapons.map((w) => meshTree(w));
        const key = hp.id + ' ' + styles.join('+');
        if (crosses(pair[0], pair[1])) problems.push(key + ' collided');
        for (const [i, slot] of layout.slots.entries()) {
          if (!crosses(pair[i], meshTree(supports)))
            problems.push(key + ' unsupported ' + i);
          const gun = transformByFrame(
            weapons[i],
            invertFrame(seat.anchor.rest),
          );
          const stock = groupBounds(
            // In seat units: a gun's size ignores the seat's scale.
            transformByFrame(tableModule(seat, slot.style, level), {
              ...slot.frame,
              scale: 1 / seat.anchor.rest.scale,
            }),
            seat.group,
          );
          const actual = groupBounds(gun, seat.group);
          expect(actual.hi[1]).toBeCloseTo(stock.hi[1], 4);
          expect(actual.lo[1]).toBeCloseTo(stock.lo[1], 4);
        }
        tested++;
      }
    }
    expect(tested).toBe(8);
    expect(problems).toEqual([]);
  });
  it('draws no pair if there is no exact reviewed equipment match', () => {
    const seat = fixture(wasp, 'right-elbow');
    const styles = ['laser.er.s2', 'ppc.s2'] as const;
    const lookup = (s: ISeatHardpoint) =>
      seatHardware(s, styles, level, SIZING).weapons.map(surfaceDigest);
    const refused = 'One gun per connection point: right-elbow';
    expect(() => lookup(seat)).toThrow(refused);
    expect(() => lookup({ ...seat, weaponLayouts: undefined })).toThrow(
      refused,
    );
  });
});
