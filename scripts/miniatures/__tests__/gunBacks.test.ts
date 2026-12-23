/**
 * A gun wider than the armor under it can have back corners which stand in
 * the air. They are named, and a short heel closes the easy ones.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { BoxGeometry } from 'three';

import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { ModuleStyle } from '@/components/gameplay/miniatureAssets/weapons';
import type { FrameVec3 } from '@/components/gameplay/miniatureHierarchy/frames';
import type { IMiniatureMount } from '@/components/gameplay/miniatureWorkshop/loadout/types';

import { seatHardware } from '@/components/gameplay/miniatureAssets/seatHardware';
import { heelSurface } from '@/components/gameplay/miniatureAssets/seatParts';
import { groupBounds } from '@/components/gameplay/miniatureAssets/surfaces';
import { MountLevel } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { IDENTITY_FRAME } from '@/components/gameplay/miniatureHierarchy/frames';
import {
  ChassisSource,
  HardpointAnchorKind,
  HardpointFacing,
  type ISeatHardpoint,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration } from '@/types/unit/BattleMechInterfaces';

import { fittingGate } from '../gallery/fittingIssues';
import {
  hangingBacks,
  hoveringLenses,
  unheeled,
  withHeels,
} from '../gallery/gunBacks';
import { type GalleryTable } from '../gallery/refine';
import { createGalleryVerifier } from '../gallery/verify';

jest.mock('../gallery/verify', () => {
  const real =
    jest.requireActual<typeof import('../gallery/verify')>('../gallery/verify');
  return {
    ...real,
    createGalleryVerifier: jest.fn(real.createGalleryVerifier),
  };
});

/** The mech's tonnage sets every gun's size. */
const TONNAGE = 75;
const LEVELS = [MountLevel.Board, MountLevel.Studio];

const gun = (
  instanceId: string,
  equipmentId = 'medium-laser',
  name = 'Medium Laser',
): IMiniatureMount => ({
  instanceId,
  equipmentId,
  name,
  location: L.LEFT_TORSO,
});
const medium = gun('a');
const large = gun('big', 'large-laser', 'Large Laser');

/** A seat which faces +y, so a gun's back is the plane at its origin. */
function seat(
  id = 'port',
  origin: FrameVec3 = [0, 0, 12],
  more: Partial<ISeatHardpoint> = {},
): ISeatHardpoint {
  return {
    id,
    group: G.Upper,
    section: S.LEFT_TORSO,
    location: L.LEFT_TORSO,
    facing: HardpointFacing.FRONT,
    anchor: {
      kind: HardpointAnchorKind.SEAT,
      seatId: id,
      rest: { ...IDENTITY_FRAME, origin },
    },
    ...more,
  };
}

/** A seat with a bracket which holds two medium lasers side by side. */
function paired(): ISeatHardpoint {
  const slot = (x: number) => ({
    style: 'laser.s2' as const,
    frame: { ...IDENTITY_FRAME, origin: [x, 0, 0] as const },
  });
  return seat('port', undefined, {
    weaponLayouts: [{ slots: [slot(-3), slot(3)] }],
  });
}

const tableOf = (...hardpoints: ISeatHardpoint[]): GalleryTable => ({
  version: 1,
  chassisId: 'fixture',
  source: ChassisSource.GALLERY_CANDIDATE,
  configuration: MechConfiguration.BIPED,
  sections: [S.PELVIS, S.CENTER_TORSO, S.LEFT_TORSO],
  joints: [],
  hardpoints,
});

type Span = readonly [number, number];

/** A box of armor, given by its extent along each axis. */
function armor(x: Span, y: Span, z: Span, group = G.Upper): IMiniatureSurface {
  const size = [x, y, z].map(([lo, hi]) => hi - lo);
  const center = [x, y, z].map(([lo, hi]) => (lo + hi) / 2);
  const geo = new BoxGeometry(size[0], size[1], size[2]).translate(
    center[0],
    center[1],
    center[2],
  );
  return {
    positions: new Float32Array(geo.getAttribute('position').array),
    indices: new Uint32Array(geo.getIndex()!.array),
    normals: new Float32Array(geo.getAttribute('normal').array),
    material: M.Armor,
    group,
  };
}

const insideOut = (mesh: IMiniatureSurface): IMiniatureSurface => ({
  ...mesh,
  indices: mesh.indices.slice().reverse(),
});

/** The outline of the back of a gun alone on the plain seat. */
function outline(level: MountLevel, style: ModuleStyle = 'laser.s2') {
  const [drawn] = seatHardware(seat(), [style], level, {
    tonnage: TONNAGE,
  }).weapons;
  const back = heelSurface(drawn, [0, 1, 0], 1, G.Upper);
  return groupBounds([back], G.Upper);
}

/** Armor which reaches a hair past the back plane, under one side of the gun
 * up to `edge`. */
const ledge = (edge = 0, group = G.Upper) =>
  armor([-20, edge], [-0.3, 0.01], [-5, 30], group);
/** Armor the given distance behind the back plane, under the whole gun. */
const floor = (gap: number, thick = 3) =>
  armor([-20, 20], [-gap - thick, -gap], [-5, 30]);

const scene = (level: MountLevel, ...body: IMiniatureSurface[]) => ({
  body,
  level,
  tonnage: TONNAGE,
});

const backs = (
  level: MountLevel,
  body: readonly IMiniatureSurface[],
  at = seat(),
) => named(hangingBacks(tableOf(at), [[medium]], scene(level, ...body)))[0];

/** Each hanging gun as its seat and instance. */
const named = (found: ReturnType<typeof hangingBacks>) =>
  found.map((row) => row.map(({ seat: at, gun: id }) => `${at} ${id}`));

describe.each(LEVELS)('the back of a gun at %s detail', (level) => {
  it('is named where it is wider than its ledge, not where it is flush', () => {
    expect(backs(level, [ledge(), floor(0.8)])).toEqual(['port a']);
    expect(backs(level, [ledge(20), floor(0.8)])).toEqual([]);
  });

  it('is named beyond 0.5 in front of the armor', () => {
    expect(backs(level, [ledge(), floor(0.49)])).toEqual([]);
    expect(backs(level, [ledge(), floor(0.51)])).toEqual(['port a']);
    // Nothing at all behind the corner.
    expect(backs(level, [ledge()])).toEqual(['port a']);
  });

  it('is measured straight back to the armor', () => {
    const measured = (...body: IMiniatureSurface[]) =>
      hangingBacks(tableOf(seat()), [[medium]], scene(level, ...body))[0][0];
    const behind = measured(ledge(), floor(0.8));
    expect(behind).toEqual({
      gun: 'a',
      seat: 'port',
      gap: expect.closeTo(0.8, 4),
      open: false,
    });
    // With nothing behind it, to the nearest armor: here the ledge's edge.
    const { hi } = outline(level);
    const aside = measured(ledge());
    expect(aside.open).toBe(true);
    expect(aside.gap).toBeCloseTo(hi[0], 3);
  });

  it('hangs on nothing however near the armor beside it is', () => {
    const { hi } = outline(level);
    const at = scene(level, ledge(hi[0] - 0.2));
    const [[found]] = hangingBacks(tableOf(seat()), [[medium]], at);
    expect(found.open).toBe(true);
    expect(found.gap).toBeCloseTo(0.2, 3);
  });

  // As on the Kheper, whose armor has two triangles with equal corners.
  it('is measured past a triangle without area', () => {
    // A line in front of the ledge: nearer than it, but no armor.
    const line: IMiniatureSurface = {
      ...ledge(),
      positions: new Float32Array([0.5, 0, -5, 0.5, 0, 30]),
      normals: new Float32Array(6),
      indices: new Uint32Array([0, 0, 1]),
    };
    const gap = (...body: IMiniatureSurface[]) =>
      hangingBacks(tableOf(seat()), [[medium]], scene(level, ...body))[0][0]
        .gap;
    expect(gap(ledge(), line)).toBeCloseTo(gap(ledge()), 6);
  });

  it('rests where armor holds it, however the shells are built', () => {
    const around = armor([-20, 20], [-4, 0.5], [-5, 30]);
    const second = armor([-19, 19], [-3, 0.6], [-4, 29]);
    expect(backs(level, [around])).toEqual([]);
    expect(backs(level, [around, second])).toEqual([]);
    expect(backs(level, [insideOut(around)])).toEqual([]);
    // The inner wall of a hollow print faces the other way, as on the Eyrie.
    expect(backs(level, [around, insideOut(second)])).toEqual([]);
  });

  it('rests in armor which only its separate plates close', () => {
    // Each plate alone surrounds less than half of what the corner sees. A
    // hair apart, they are no single shell.
    const plate = (from: number, count: number, off: number) => {
      const box = armor([-20 - off, 20 + off], [-4 - off, 0.5 + off], [-5, 30]);
      return {
        ...box,
        indices: box.indices.slice(6 * from, 6 * (from + count)),
      };
    };
    const [sides, front, back, ends] = [
      plate(0, 2, 0),
      plate(2, 1, 0.001),
      plate(3, 1, 0.002),
      plate(4, 2, 0.003),
    ];
    expect(backs(level, [sides, front, back, ends])).toEqual([]);
    expect(backs(level, [front])).toEqual(['port a']);
  });

  it('takes no armor of another motion group', () => {
    expect(backs(level, [ledge(), floor(0.8), ledge(20, G.Lower)])).toEqual([
      'port a',
    ]);
  });

  it('rests on an edge 0.02 away', () => {
    const { hi } = outline(level);
    expect(backs(level, [ledge(hi[0] - 0.01), floor(0.8)])).toEqual([]);
    expect(backs(level, [ledge(hi[0] - 0.05), floor(0.8)])).toEqual(['port a']);
  });

  it('is named although a heel too short reaches back from it', () => {
    const short = seat('port', undefined, { heelDepth: 0.2 });
    expect(backs(level, [ledge(), floor(0.8)], short)).toEqual(['port a']);
  });

  it('is named for each gun of a pair, but not on the artist pieces', () => {
    const pair = paired();
    const loadouts = [[medium, gun('b')]];
    const at = scene(level, ledge(), floor(0.8));
    expect(named(hangingBacks(tableOf(pair), loadouts, at))).toEqual([
      ['port b'],
    ]);
    expect(hangingBacks(tableOf(pair), loadouts, at, () => ['b'])).toEqual([
      [],
    ]);
    // A pair has no heel.
    const table = tableOf(pair);
    expect(withHeels(table, loadouts, [], at)).toBe(table);
  });
});

describe.each(LEVELS)('a longer heel at %s detail', (level) => {
  const run = (
    body: readonly IMiniatureSurface[],
    stock: readonly (readonly IMiniatureMount[])[] = [[medium]],
    table = tableOf(seat()),
  ) => {
    const at = scene(level, ...body);
    const fitted = withHeels(table, stock, [], at);
    return {
      table,
      fitted,
      depth: fitted.hardpoints[0].heelDepth,
      hanging: named(hangingBacks(fitted, stock, at)),
    };
  };

  it('ends just inside the armor and moves nothing', () => {
    const { table, fitted, depth, hanging } = run([ledge(), floor(0.8)]);
    expect(depth).toBeCloseTo(0.85, 4);
    expect(hanging).toEqual([[]]);
    expect(fitted.hardpoints[0].anchor).toEqual(table.hardpoints[0].anchor);
    const weapons = (at: ISeatHardpoint) =>
      seatHardware(at, ['laser.s2'], level, { tonnage: TONNAGE }).weapons;
    expect(weapons(fitted.hardpoints[0])).toEqual(weapons(table.hardpoints[0]));
  });

  it('is at most 1.2 long, and leaves the rest named', () => {
    expect(run([ledge(), floor(1.14)]).depth).toBeCloseTo(1.19, 4);
    for (const body of [[ledge(), floor(1.16)], [ledge()]]) {
      const { table, fitted, hanging } = run(body);
      expect(fitted).toBe(table);
      expect(hanging).toEqual([['port a']]);
    }
  });

  it('is not given where the back rests close enough', () => {
    const { table, fitted } = run([ledge(), floor(0.3)]);
    expect(fitted).toBe(table);
  });

  it('serves a gun alone where the seat also holds a pair', () => {
    const pair = paired();
    const stock = [[medium], [medium, gun('b')]];
    const { depth, hanging } = run([ledge(), floor(0.8)], stock, tableOf(pair));
    expect(depth).toBeCloseTo(0.85, 4);
    expect(hanging).toEqual([[], ['port b']]);
  });

  it('is refused where it changes the section check', () => {
    const real =
      jest.requireActual<typeof import('../gallery/verify')>(
        '../gallery/verify',
      ).createGalleryVerifier;
    jest.mocked(createGalleryVerifier).mockImplementationOnce((...args) => {
      const verifier = real(...args);
      return {
        ...verifier,
        checkSections: (table) =>
          table?.hardpoints[0].heelDepth ? ['cut-support:x'] : [],
      };
    });
    const { table, fitted } = run([ledge(), floor(0.8)]);
    expect(fitted).toBe(table);
  });

  it('serves the deepest stock gun of the seat, or none', () => {
    const { lo, hi } = outline(level);
    // Under the narrow gun only, with armor farther back for the wide one.
    const near = armor(
      [lo[0] - 0.05, hi[0] + 0.05],
      [-1, -0.8],
      [lo[2] - 0.05, hi[2] + 0.05],
    );
    const far = armor([-20, 20], [-4, -1], [-5, 30]);
    const stock = [[medium], [large]];
    const both = run([ledge(), near, far], stock);
    expect(both.depth).toBeCloseTo(1.05, 4);
    expect(both.hanging).toEqual([[], []]);
    const open = run([ledge(), near], stock);
    expect(open.fitted).toBe(open.table);
    // No heel at all: the narrow gun stays named with the wide one.
    expect(open.hanging).toEqual([['port a'], ['port big']]);
  });

  it('is refused where it comes out behind a thin plate', () => {
    const { table, fitted } = run([ledge(), floor(0.8, 0.02)]);
    expect(fitted).toBe(table);
  });

  it('is refused where it meets a neighbour', () => {
    // A second gun recessed behind the ledge, where the heel would pass.
    const [drawn] = seatHardware(seat(), ['laser.s2'], level, {
      tonnage: TONNAGE,
    }).weapons;
    const length = groupBounds(drawn, G.Upper).hi[1];
    const { hi } = outline(level);
    const stud = seat('stud', [hi[0], -0.1 - length, 12]);
    const table = tableOf(seat(), stud);
    const body = [ledge(), floor(0.8)];
    expect(run(body, [[medium]], table).depth).toBeCloseTo(0.85, 4);
    expect(run(body, [[medium, gun('b')]], table).depth).toBeUndefined();
  });

  it('keeps the depth a points file gave', () => {
    // A thin plate where a second, shorter heel would end.
    const plate = armor([-20, 20], [-0.7, -0.62], [-5, 30]);
    const own = tableOf(seat('port', undefined, { heelDepth: 1 }));
    const kept = run([ledge(), plate, floor(1.6)], [[medium]], own);
    expect(kept.fitted).toBe(own);
    expect(kept.hanging).toEqual([['port a']]);
  });

  it('is refused where it would change an issue already found', () => {
    // Nothing holds this gun. A heel would, but the stock checks have run.
    const { table, fitted } = run([floor(0.8)]);
    expect(fitted).toBe(table);
  });

  it('is measured anew where a seat comes from the other level', () => {
    const studio = run([ledge(), floor(0.8)]).fitted.hardpoints;
    const taken = tableOf(...unheeled(studio));
    const board = run([ledge(), floor(0.6)], [[medium]], taken);
    expect(board.depth).toBeCloseTo(0.65, 4);
    expect(studio[0].heelDepth).toBeCloseTo(0.85, 4);
  });
});

// The gun on the port is as short as the flush lens on the other seat.
describe.each(LEVELS)('a gun as short as a lens at %s detail', (level) => {
  const lens = seat('lens', [40, 0, 12], {
    location: L.RIGHT_TORSO,
    section: S.RIGHT_TORSO,
    barrelFit: { width: 9, height: 9, front: 2 },
  });
  const twin = { ...gun('b'), location: L.RIGHT_TORSO };
  const under = armor([20, 60], [-4, 0.5], [-5, 30]);
  const port = { ...seat(), lensLengths: { lens: ['laser.s2'] } };
  const table = tableOf(port, lens);
  const both = [[medium, twin]];
  const run = (gap: number, stock = both, trials: typeof both = []) => {
    const at = scene(level, ledge(), floor(gap), under);
    const fitted = withHeels(table, stock, trials, at);
    const rows = [...trials, ...stock];
    return {
      depth: fitted.hardpoints[0].heelDepth,
      bare: hoveringLenses(table, rows, at),
      hovering: hoveringLenses(fitted, rows, at),
    };
  };

  it('gets a heel for any gap behind it', () => {
    const { depth, bare, hovering } = run(0.3);
    expect(bare).toEqual(['port']);
    expect(depth).toBeCloseTo(0.35, 4);
    expect(hovering).toEqual([]);
    // Alone it has the table's length, and so close to the armor it rests.
    expect(run(0.3, [[medium]])).toEqual({ bare: [], hovering: [] });
  });

  it('is named where no heel closes the gap', () => {
    const { depth, hovering } = run(1.5);
    expect(depth).toBeUndefined();
    expect(hovering).toEqual(['port']);
  });

  it('counts in a trial build too', () => {
    expect(run(0.3, [[medium]], both).depth).toBeCloseTo(0.35, 4);
    expect(run(1.5, [[medium]], both).hovering).toEqual(['port']);
  });
});

describe('the parts a fitting holds itself', () => {
  it('are kept for the last build which was accepted', () => {
    const gate = fittingGate(['collision:arm[0]/chest[0]']);
    expect(gate.own).toEqual([]);
    expect(gate.allows(MountLevel.Studio, ['blocked:x[0]'], ['pod'])).toBe(
      false,
    );
    expect(gate.own).toEqual([]);
    expect(gate.allows(MountLevel.Studio, [], ['pod', 'gun-1'])).toBe(true);
    expect(gate.own).toEqual(['pod', 'gun-1']);
  });
});
