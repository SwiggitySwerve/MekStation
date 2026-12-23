/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import {
  LEVELS,
  MountLevel,
} from '@/components/gameplay/miniatureAssets/weaponGeometry';
import {
  type ISectionCut,
  SectionCutMode as Mode,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import { BODY_SIDES, sideOf } from '../gallery/bodySides';
import {
  HAND_OVER_BODIES,
  HIP_LOSSES,
  checkHipTops,
  handOver,
  handOverHipTops,
} from '../gallery/hipTops';
import { newlyLoose } from '../gallery/loosePieces';
import { moveShells } from '../gallery/moveShells';
import { loseSections } from '../gallery/sectionLoss';
import { stripMesh } from '../gallery/stripMesh';
import { countOpenSeams } from '../gallery/verifySeams';
import { exactStockFit } from '../reviewStock';
import {
  box,
  damage,
  drawnTriangles,
  mirrored,
  sideShellsOnWaist,
  surface,
  type V,
} from './catapult.test-support';

/** Side walls for both torsos and arms, and a thigh cut under each drum. */
function cuts(wall: number, arm: number, knee = 4.5): ISectionCut[] {
  return BODY_SIDES.flatMap((body): ISectionCut[] => {
    const { sign, torso, thigh } = body;
    const side = (section: S, x: number): ISectionCut => ({
      section,
      group: G.Upper,
      mode: Mode.CLIP_AND_CAP,
      plane: { point: [sign * x, 0, 0], normal: [sign, 0, 0] },
    });
    const x = mirrored(sign, [0, 20]);
    return [
      side(torso, wall),
      side(body.arm, arm),
      {
        section: thigh,
        group: G.Lower,
        mode: Mode.REMOVE_SHELLS,
        plane: { point: [0, 0, knee], normal: [0, 0, -1] },
        bounds: { lo: [x[0], -5, 0], hi: [x[1], 5, 10] },
      },
    ];
  });
}

/** A hand-over whose planned cuts are also the ones that ship. */
const over = (
  body: readonly IMiniatureSurface[],
  plan: readonly ISectionCut[],
  label: string,
) => handOver(body, plan, label, () => plan);

const hull = box([-8, 8], [-2, 2], [14, 20]);
const centre = {
  pelvis: box([-1, 1], [-1, 1], [6, 10]),
  plate: box([-1, 1], [-1, 1], [10, 11]),
};
const drum = (sign: number, width: readonly [number, number] = [3, 5]) =>
  box(mirrored(sign, width), [-1, 1], [5, 10]);
const leg = (sign: number) => box(mirrored(sign, [3, 5]), [-1, 1], [0, 4]);
const top = (sign: number) => box(mirrored(sign, [3, 5]), [-1, 1], [10, 12]);
/** A box outboard of the drum: a second casting, or a piece standing on one. */
const outboard = (sign: number, z: readonly [number, number]) =>
  box(mirrored(sign, [6, 7]), [-1, 1], z);

function hips(
  upper: readonly V[][][] = [top(-1), top(1), centre.plate, hull],
  lower: readonly V[][][] = [centre.pelvis, drum(-1), drum(1), leg(-1), leg(1)],
) {
  return [surface(G.Lower, ...lower), surface(G.Upper, ...upper)];
}

const lose = (
  body: readonly IMiniatureSurface[],
  plan: readonly ISectionCut[],
  lost: S,
) => {
  const table = { configuration: C.BIPED, sectionCuts: plan };
  const { surfaces, cuts: selected } = damage({ body, table }, [lost]);
  return { surfaces, selected };
};
const shapes = (surfaces: readonly IMiniatureSurface[], group?: G) =>
  drawnTriangles(surfaces.filter((s) => !group || s.group === group))
    .map((t) => t.shape)
    .sort();
const upperReach = (surfaces: readonly IMiniatureSurface[], sign: number) =>
  Math.max(
    ...surfaces
      .filter((s) => s.group === G.Upper)
      .flatMap((s) =>
        Array.from(
          { length: s.positions.length / 3 },
          (_, i) => sign * s.positions[3 * i],
        ),
      ),
  );

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

it.each([
  // Wholly right, wholly left, touching centre from each side, and across it.
  [[0.001, 5], 1],
  [[-5, -0.001], -1],
  [[0, 5], 0],
  [[-5, 0], 0],
  [[-1, 5], 0],
] as const)('tells which side a piece spanning %j is on', (x, side) => {
  const [shell] = stripMesh(
    [surface(G.Lower, box(x, [-1, 1], [0, 1]))],
    G.Lower,
  ).shells;
  expect(sideOf(shell)).toBe(side);
});

it('pairs each side with its own sections', () => {
  expect(BODY_SIDES).toEqual([
    {
      name: 'left',
      sign: -1,
      arm: 'left-upper-arm',
      torso: 'left-torso',
      thigh: 'left-thigh',
    },
    {
      name: 'right',
      sign: 1,
      arm: 'right-upper-arm',
      torso: 'right-torso',
      thigh: 'right-thigh',
    },
  ]);
});

it('checks each arm and torso, both torsos, and each torso with its leg', () => {
  expect(HIP_LOSSES).toEqual([
    ['left-upper-arm'],
    ['right-upper-arm'],
    ['left-torso'],
    ['right-torso'],
    ['left-torso', 'right-torso'],
    ['left-torso', 'left-thigh'],
    ['right-torso', 'right-thigh'],
  ]);
});

it('leaves a body whole when its table has no cut for the loss, as the app does', () => {
  const body = hips();
  const onlyLeftArm = cuts(4, 6).filter((c) => c.section === S.LEFT_UPPER_ARM);
  const loss = loseSections(body, [S.RIGHT_UPPER_ARM], onlyLeftArm);
  expect(loss.selected).toEqual([]);
  expect(loss.after).toBe(body);
});

it('refuses to judge a loss without any section cuts', () => {
  // The cutter would fall back to generic cuts, whose seams nobody checks.
  expect(() => loseSections(hips(), [S.RIGHT_TORSO], [])).toThrow(
    /without section cuts/,
  );
});

itWithModels.each([...HAND_OVER_BODIES])(
  'hands over the tops of every body on the list: %s',
  async (id) => {
    // The same preparation the stock review runs for this body.
    const { fit } = await exactStockFit(id);
    for (const level of LEVELS) {
      const { original, stock } = fit.levels[level];
      const printed = new Set(shapes(original, G.Lower));
      const legs = new Set(shapes(stock.surfaces, G.Lower));
      const handed = shapes(original, G.Upper).some(
        (s) => legs.has(s) && !printed.has(s),
      );
      expect({ level, handed }).toEqual({ level, handed: true });
      const left = sideShellsOnWaist(
        original,
        stripMesh(stock.surfaces, G.Upper),
      );
      expect({ level, left: left.length }).toEqual({ level, left: 0 });
    }
  },
  240000,
);

describe('handing the hip tops to the legs', () => {
  const plan = cuts(4, 6);

  it('slices the hip tops with the side torso until they are handed over', () => {
    const body = hips();
    expect(upperReach(lose(body, plan, S.RIGHT_TORSO).surfaces, 1)).toBe(4);
    const moved = over(body, plan, 'test studio').body;
    const handed = surface(G.Lower, top(-1), top(1));
    expect(shapes(moved, G.Lower)).toEqual(
      [...shapes(body, G.Lower), ...shapes([handed])].sort(),
    );
    // The centre plate stays on the torso, and nothing else changes.
    expect(shapes(moved, G.Upper)).toEqual(
      shapes([surface(G.Upper, centre.plate, hull)]),
    );
    for (const { arm, torso } of BODY_SIDES)
      for (const lost of [arm, torso]) {
        const { surfaces, selected } = lose(moved, plan, lost);
        const kept = shapes(surfaces);
        expect(
          shapes([surface(G.Lower, top(-1), top(1))]).every((s) =>
            kept.includes(s),
          ),
        ).toBe(true);
        expect(countOpenSeams(moved, surfaces, selected)).toBe(0);
      }
  });

  it('keeps the drum and its top when the leg below it goes', () => {
    const moved = over(hips(), plan, 'test studio').body;
    const { surfaces } = lose(moved, plan, S.RIGHT_THIGH);
    expect(shapes(surfaces)).toEqual(
      shapes(moved).filter(
        (s) => !shapes([surface(G.Lower, leg(1))]).includes(s),
      ),
    );
  });

  it('sends a top on a thigh casting away with that leg', () => {
    // A second casting on each side reaches the waist and hangs lower.
    const casting = (sign: number) => outboard(sign, [-4, 10]);
    const onCasting = (sign: number) => outboard(sign, [10, 11]);
    const body = hips(
      [top(-1), top(1), onCasting(-1), onCasting(1), centre.plate, hull],
      [centre.pelvis, drum(-1), drum(1), casting(-1), casting(1)],
    );
    const moved = over(body, cuts(4, 8, 7), 'test studio').body;
    const { surfaces } = lose(moved, cuts(4, 8, 7), S.RIGHT_THIGH);
    const gone = shapes([surface(G.Lower, casting(1), onCasting(1))]);
    expect(shapes(surfaces)).toEqual(
      shapes(moved).filter((s) => !gone.includes(s)),
    );
  });

  it('refuses a leg loss that takes a top from the other side', () => {
    const casting = outboard(1, [-4, 10]);
    const body = hips(
      [top(-1), top(1), outboard(1, [10, 11]), centre.plate, hull],
      [centre.pelvis, drum(-1), drum(1), casting],
    );
    const planned = cuts(4, 8, 7);
    const wide = planned.map((c) =>
      c.section === S.LEFT_THIGH
        ? { ...c, bounds: { lo: c.bounds!.lo, hi: [20, 5, 10] as const } }
        : c,
    );
    expect(() => handOver(body, planned, 'test studio', () => wide)).toThrow(
      /test studio right: losing left-thigh .*hip top/,
    );
  });

  it('refuses a hip top with one rim corner moved off the drum', () => {
    const moved = top(1).map((face) =>
      face.map(
        (p): V =>
          p[0] === 5 && p[1] === -1 && p[2] === 10 ? [5.01, -1, 10] : p,
      ),
    );
    expect(() =>
      over(hips([top(-1), moved, centre.plate, hull]), plan, 'test studio'),
    ).toThrow(/test studio right: .*rim/);
  });

  it('refuses a side with no hip top starting on the waist', () => {
    const fused = box([3, 5], [-1, 1], [10.5, 12]);
    expect(() =>
      over(hips([top(-1), fused, centre.plate, hull]), plan, 'test board'),
    ).toThrow(/test board right: no hip top/);
  });

  it('refuses to hand a centre casting to the legs', () => {
    const wide = box([-5, 5], [-1, 1], [10, 11]);
    expect(() =>
      over(
        hips([wide, hull], [drum(-1), drum(1), box([-1, 1], [-1, 1], [6, 10])]),
        plan,
        'test board',
      ),
    ).toThrow(/test board .*centre/);
  });

  // Two blocks sharing one upright edge: the rim touches itself there.
  const pinched = (z: readonly [number, number]) => [
    ...box([3, 4], [-1, 0], z),
    ...box([4, 5], [0, 1], z),
  ];
  const pinchedHips = (drumShape = pinched([5, 10])) =>
    hips(
      [top(-1), pinched([10, 12]), centre.plate, hull],
      [centre.pelvis, drum(-1), drumShape, leg(-1)],
    );
  const rightTop = (body: readonly IMiniatureSurface[]) =>
    stripMesh(body, G.Upper).shells.find((s) => s.lo[0] === 3)!.id;

  it('accepts a rim that touches itself only when every edge matches', () => {
    const body = pinchedHips();
    expect(
      moveShells(body, G.Upper, [rightTop(body)], 'leg-rim'),
    ).toBeUndefined();
    const joined = moveShells(
      body,
      G.Upper,
      [rightTop(body)],
      'leg-rim-pinched',
    );
    expect(joined).toBeDefined();
    expect(stripMesh(joined!.surfaces, G.Lower).shells).toHaveLength(
      stripMesh(body, G.Lower).shells.length,
    );
    // One drum corner a thousandth out of place is a near miss.
    const near = pinchedHips(
      pinched([5, 10]).map((face) =>
        face.map(
          (p): V =>
            p[0] === 5 && p[1] === 1 && p[2] === 10 ? [5.001, 1, 10] : p,
        ),
      ),
    );
    expect(
      moveShells(near, G.Upper, [rightTop(near)], 'leg-rim-pinched'),
    ).toBeUndefined();
  });

  it('accepts a zero-length rim edge that the legs carry too', () => {
    // A collapsed sliver on the waist, as the artist mesh has on one hip.
    const sliver = (far: V): V[][] => [[[3, -1, 10], [3, -1, 10], far]];
    const upper = [
      top(-1),
      [...top(1), ...sliver([3, -1, 12])],
      centre.plate,
      hull,
    ];
    const lower = (shape: readonly V[][]) => [
      centre.pelvis,
      drum(-1),
      [...drum(1), ...shape],
      leg(-1),
    ];
    const body = hips(upper, lower(sliver([3, -1, 5])));
    expect(
      moveShells(body, G.Upper, [rightTop(body)], 'leg-rim'),
    ).toBeUndefined();
    expect(
      moveShells(body, G.Upper, [rightTop(body)], 'leg-rim-pinched'),
    ).toBeDefined();
    // Without its partner on the legs the edge is still refused.
    const alone = hips(upper, lower([]));
    expect(
      moveShells(alone, G.Upper, [rightTop(alone)], 'leg-rim-pinched'),
    ).toBeUndefined();
  });

  // Pieces beside the tops, starting a hundredth above the waist.
  const beside = (y: readonly [number, number], height = 12) =>
    BODY_SIDES.map(({ sign }) =>
      box(mirrored(sign, [5.2, 5.8]), y, [10.01, height]),
    );

  it('refuses a hip piece just off the waist that a torso would slice', () => {
    const body = hips([
      top(-1),
      top(1),
      ...beside([-1, 1]),
      centre.plate,
      hull,
    ]);
    expect(() => over(body, cuts(4, 7), 'test studio')).toThrow(
      /test studio left: .*hip piece/,
    );
  });

  it('lets a torso take a piece that sits in front of the hip tops', () => {
    const body = hips([top(-1), top(1), ...beside([3, 4]), centre.plate, hull]);
    expect(() => over(body, cuts(4, 7), 'test studio')).not.toThrow();
  });

  it.each([
    ['wholly below the tops', 10.6],
    ['mostly below the tops', 13],
  ])('refuses a sliced hip piece that is %s', (_, height) => {
    // The tops span z 10 to 12. A torso loss would slice these pieces.
    const low = beside([-1, 1], height);
    const body = hips([top(-1), top(1), ...low, centre.plate, hull]);
    expect(() => over(body, cuts(4, 7), 'test studio')).toThrow(
      /test studio left: .*hip piece/,
    );
  });

  it('lets a torso take a piece that stands mostly above the hip tops', () => {
    // Like the H2's rear plates: from just off the waist to far above the tops.
    const tall = beside([-1, 1], 20);
    const body = hips([top(-1), top(1), ...tall, centre.plate, hull]);
    expect(() => over(body, cuts(4, 7), 'test studio')).not.toThrow();
  });

  /** Clips each thigh's legs outboard of x=4, which slices a top once it
   * rides the legs. */
  const clips = BODY_SIDES.map(({ sign, thigh }): ISectionCut => {
    const [near, far] = mirrored(sign, [4, 20]);
    return {
      section: thigh,
      group: G.Lower,
      mode: Mode.CLIP_AND_CAP,
      clipBounds: true,
      plane: { point: [sign * 4, 0, 0], normal: [sign, 0, 0] },
      bounds: { lo: [near, -5, -1], hi: [far, 5, 15] },
    };
  });
  const slicing = [...plan.filter((c) => c.group === G.Upper), ...clips];

  it('refuses a leg cut that slices a hip top', () => {
    expect(() =>
      over(hips([top(-1), top(1), hull]), slicing, 'test studio'),
    ).toThrow(/test studio left: .*hip top/);
  });

  it('refuses an unchanged body, which was handed no hip top', () => {
    const body = hips();
    expect(() => checkHipTops(body, body, plan, 'test studio')).toThrow(
      /test studio left: no hip top was handed/,
    );
  });

  /** A second cut for the right torso, just above the waist. */
  const low = (group: G, at: number, outward: -1 | 1): ISectionCut => ({
    section: S.RIGHT_TORSO,
    group,
    mode: Mode.CLIP_AND_CAP,
    clipBounds: true,
    plane: { point: [at, 0, 0], normal: [outward, 0, 0] },
    bounds: {
      lo: [outward < 0 ? -20 : at, -5, 10.5],
      hi: [outward < 0 ? at : 20, 5, 13],
    },
  });

  it('refuses a torso cut that slices a top the legs carry', () => {
    const shipped = [...plan, low(G.Lower, 4, 1)];
    expect(() => handOver(hips(), plan, 'test studio', () => shipped)).toThrow(
      /test studio right: losing right-torso .*hip top/,
    );
  });

  it('refuses a torso cut that slices a hip piece on the other side', () => {
    const body = hips([
      top(-1),
      top(1),
      ...beside([-1, 1]),
      centre.plate,
      hull,
    ]);
    // Walls at 6 and 7 clear the pieces, which span 5.2 to 5.8.
    const clear = cuts(6, 7);
    expect(() =>
      handOver(body, plan, 'test studio', () => clear),
    ).not.toThrow();
    expect(() =>
      handOver(body, plan, 'test studio', () => [
        ...clear,
        low(G.Upper, -5.5, -1),
      ]),
    ).toThrow(/test studio left: losing right-torso .*hip piece/);
  });

  /** Clips the right leg above or below a height, and nothing on the left. */
  const level = (section: S, z: number, up: -1 | 1): ISectionCut => ({
    section,
    group: G.Lower,
    mode: Mode.CLIP_AND_CAP,
    plane: { point: [0, 0, z], normal: [0, 0, up] },
    bounds: { lo: [2, -5, up < 0 ? -1 : z], hi: [20, 5, up < 0 ? z : 15] },
  });

  it('refuses a leg loss that leaves a slice of a hip top floating', () => {
    // Two clips keep only a band of the top, with none of its old corners.
    const band = [
      ...plan,
      level(S.RIGHT_SHIN, 11, 1),
      level(S.RIGHT_FOOT, 10.25, -1),
    ];
    expect(() => handOver(hips(), plan, 'test studio', () => band)).toThrow(
      /test studio right: losing right-thigh .*hip top/,
    );
  });

  it.each([
    // In both, the casting vanishes when it is cut by itself. A far foot makes
    // the whole body's tolerance wide enough to keep some of it.
    ['two of its own faces', [[S.RIGHT_SHIN, 4.99984, 1, 4.5, 15]]],
    [
      'a band with none of its own faces',
      [
        [S.RIGHT_SHIN, 11, 1, 12.00016, 15],
        [S.RIGHT_SHIN, 9, 1, 11.5, 15],
        [S.RIGHT_FOOT, 10.25, -1, 0, 10.25],
      ],
    ],
  ] as const)('refuses clips that leave %s of a hip casting', (_, clips) => {
    const body = hips(undefined, [
      ...[centre.pelvis, drum(-1), drum(1), leg(-1), leg(1)],
      box([-20, -19], [-1, 1], [0, 2]),
    ]);
    const shipped = clips.map(
      ([section, z, up, from, to]): ISectionCut => ({
        section,
        group: G.Lower,
        mode: Mode.CLIP_AND_CAP,
        plane: { point: [0, 0, z], normal: [0, 0, up] },
        bounds: { lo: [2, -5, from], hi: [20, 5, to] },
      }),
    );
    expect(() =>
      handOver(body, plan, 'test studio', () => [...plan, ...shipped]),
    ).toThrow(/test studio right: losing right-thigh .*hip top/);
  });

  it('refuses a leg loss that shortens the casting under a whole top', () => {
    // The drum has a ring of corners at 9, so a cut at 8 misses its rim.
    const ringed = [
      ...box([3, 5], [-1, 1], [5, 9]).filter((_, i) => i !== 2 && i !== 3),
      ...box([3, 5], [-1, 1], [9, 10]).slice(2),
    ];
    const body = hips(undefined, [
      centre.pelvis,
      drum(-1),
      ringed,
      leg(-1),
      leg(1),
    ]);
    expect(() =>
      handOver(body, plan, 'test studio', () => [
        ...plan,
        level(S.RIGHT_SHIN, 8, -1),
      ]),
    ).toThrow(/test studio right: losing right-thigh .*hip top/);
  });

  it('refuses a leg loss that slices a hip piece left on the torso', () => {
    const piece = box([4.8, 5.8], [-1, 1], [10.01, 13]);
    const body = hips([top(-1), top(1), piece, centre.plate, hull]);
    const shipped = [
      ...plan,
      { ...level(S.RIGHT_SHIN, 12.5, 1), group: G.Upper },
    ];
    expect(() => handOver(body, plan, 'test studio', () => shipped)).toThrow(
      /test studio right: losing right-thigh cuts a hip piece/,
    );
  });

  it('refuses a loss that takes the only support of a hip piece', () => {
    // The piece hangs from a housing that leaves with the right arm.
    const piece = box([5.2, 5.8], [-1, 1], [10.01, 13]);
    const housing = box([5.5, 12], [-1, 1], [12.5, 16]);
    const body = hips([top(-1), top(1), piece, housing, centre.plate, hull]);
    const clear = cuts(6, 7);
    expect(() =>
      handOver(body, plan, 'test studio', () => clear),
    ).not.toThrow();
    const taking = clear.map((c) =>
      c.section === S.RIGHT_UPPER_ARM ? { ...c, mode: Mode.REMOVE_SHELLS } : c,
    );
    expect(() => handOver(body, plan, 'test studio', () => taking)).toThrow(
      /test studio right-upper-arm: .*loose/,
    );
  });

  it('refuses a hip piece that only the cut of the whole body reaches', () => {
    // A bigger mesh is cut with a wider tolerance. These bounds start 0.00016
    // past the piece: too far for the piece alone, near enough in the body.
    const piece = box([4.8, 5.8], [-1, 1], [10.01, 13]);
    const body = hips([top(-1), top(1), piece, centre.plate, hull]);
    const near = cuts(6, 7).map(
      (c): ISectionCut =>
        c.section === S.RIGHT_UPPER_ARM
          ? {
              ...c,
              plane: { point: [5.3, 0, 0], normal: [1, 0, 0] },
              bounds: { lo: [5.80016, -5, 10], hi: [20, 5, 21] },
            }
          : c,
    );
    expect(() => handOver(body, plan, 'test studio', () => near)).toThrow(
      /test studio right: losing right-upper-arm .*hip piece/,
    );
  });

  it('tells a newly loose piece from an old one of the same size', () => {
    // Two pyramids fill opposite corners of one box. Only one hangs from the
    // housing; the other is loose from the start.
    const pyramid = (a: V, b: V, c: V, d: V): V[][] => [
      [a, c, b],
      [a, b, d],
      [a, d, c],
      [b, c, d],
    ];
    const old = pyramid(
      [5.2, -1, 10.01],
      [5.8, -1, 10.01],
      [5.2, 1, 10.01],
      [5.2, -1, 13],
    );
    const held = pyramid(
      [5.8, 1, 13],
      [5.8, -1, 13],
      [5.2, 1, 13],
      [5.8, 1, 10.01],
    );
    const housing = box([5.5, 12], [-1, 1], [12.5, 16]);
    const upper = [top(-1), top(1), old, held, centre.plate, hull];
    // The gallery reads both groups; the head test reads one.
    for (const rule of [{}, { group: G.Upper, longShellsOnly: true }]) {
      const loose = newlyLoose(hips([...upper, housing]), rule);
      expect(loose(hips([...upper, housing]))).toHaveLength(0);
      expect(loose(hips(upper))).toHaveLength(1);
    }
  });

  it('holds the cuts that ship to the hip rules', () => {
    expect(() =>
      handOver(
        hips([top(-1), top(1), hull]),
        plan,
        'test studio',
        () => slicing,
      ),
    ).toThrow(/test studio left: .*hip top/);
  });

  it('hands over a top that no arm or torso loss cuts', () => {
    // Both walls stand outboard of the tops, as on the H2.
    const body = hips();
    const moved = over(body, cuts(6, 8), 'test studio').body;
    expect(shapes(moved, G.Lower)).toEqual(
      [
        ...shapes(body, G.Lower),
        ...shapes([surface(G.Lower, top(-1), top(1))]),
      ].sort(),
    );
    expect(shapes(moved, G.Upper)).toEqual(
      shapes([surface(G.Upper, centre.plate, hull)]),
    );
  });

  it('refuses a body whose legs do not carry a side hip top', () => {
    const casting = outboard(1, [2, 10]);
    const second = outboard(1, [10, 11]);
    const lower = [centre.pelvis, drum(-1), drum(1), casting];
    const print = hips([top(-1), top(1), second, hull], lower);
    const body = hips([second, hull], [...lower, top(-1), top(1)]);
    const plan = cuts(8, 9);
    expect(() => checkHipTops(print, body, plan, 'test studio')).toThrow(
      /test studio right: a hip top is left on the torso/,
    );
  });

  it('refuses a waist piece that barely crosses the centre', () => {
    // Neither a pelvis piece, which straddles the centre, nor one side's top.
    const lopsided = box([-0.2, 2.5], [2, 3], [10, 11]);
    expect(() =>
      over(hips([top(-1), top(1), lopsided, hull]), cuts(6, 8), 'test board'),
    ).toThrow(/test board centre: cannot tell/);
  });

  it('names the body that has too many vertices to number', () => {
    const count = 2 ** 17 + 1;
    const many: IMiniatureSurface = {
      ...surface(G.Lower),
      positions: Float32Array.from({ length: 3 * count }, (_, i) =>
        i % 3 ? 0 : 1 + i / 3,
      ),
      normals: new Float32Array(3 * count),
      indices: Uint32Array.from({ length: count - (count % 3) + 3 }, (_, i) =>
        Math.min(i, count - 1),
      ),
    };
    const body = [...hips(), many];
    const plan = cuts(4, 6);
    expect(() => checkHipTops(body, body, plan, 'test studio')).toThrow(
      /test studio: too many vertices/,
    );
  });

  /** A pelvis cast in one piece with both legs, drawn in x and z and two
   * units deep: two columns up to the waist at x 3 to 5, with edges round them
   * at 9.5 if `ringed`, and a bridge between them. With `seamed` the bridge
   * has a joint on the centre line. */
  function pelvisAndLegs(seamed = false, ringed = true): V[][] {
    const heights = ringed ? [0, 5, 8, 9.5, 10] : [0, 5, 8, 10];
    const quads: [number, number, number, number][] = [];
    for (const { sign } of BODY_SIDES) {
      for (const [k, z] of heights.slice(1).entries())
        quads.push([...mirrored(sign, [3, 5]), heights[k], z]);
      quads.push([...mirrored(sign, [2, 3]), 5, 8]);
      if (seamed) quads.push([...mirrored(sign, [0, 2]), 5, 8]);
    }
    if (!seamed) quads.push([-2, 2, 5, 8]);
    const around = ([x0, x1, z0, z1]: (typeof quads)[number]) =>
      [
        [x0, z0],
        [x1, z0],
        [x1, z1],
        [x0, z1],
      ] as const;
    const side = (a: readonly number[], b: readonly number[]) =>
      [String(a), String(b)].sort().join();
    const sides = quads.flatMap((q) => {
      const c = around(q);
      return c.map((a, i) => side(a, c[(i + 1) % 4]));
    });
    return quads.flatMap((quad) => {
      const c = around(quad);
      const at = (i: number, y: number): V => [c[i][0], y, c[i][1]];
      const flat = [
        [at(0, -1), at(1, -1), at(2, -1)],
        [at(0, -1), at(2, -1), at(3, -1)],
        [at(0, 1), at(2, 1), at(1, 1)],
        [at(0, 1), at(3, 1), at(2, 1)],
      ];
      // A side shared by two quads lies inside the casting.
      const walls = c.flatMap((a, i) => {
        const j = (i + 1) % 4;
        return sides.filter((k) => k === side(a, c[j])).length > 1
          ? []
          : [
              [at(i, -1), at(i, 1), at(j, 1)],
              [at(i, -1), at(j, 1), at(j, -1)],
            ];
      });
      return [...flat, ...walls];
    });
  }

  /** Takes what lies below `z` from `from` outward on one side. A negative
   * `from` reaches past the centre. */
  const knife = (
    section: S,
    sign: number,
    z: number,
    from = 2,
  ): ISectionCut => {
    const [near, far] = mirrored(sign, [from, 20]);
    return {
      section,
      group: G.Lower,
      mode: Mode.CLIP_AND_CAP,
      clipBounds: true,
      plane: { point: [0, 0, z], normal: [0, 0, -1] },
      bounds: { lo: [near, -5, -1], hi: [far, 5, 15] },
    };
  };
  const [left, right] = BODY_SIDES;
  const walls = plan.filter((c) => c.group === G.Upper);
  const legs = (low: number, high = low, from = 2) => [
    ...walls,
    knife(left.thigh, -1, low, from),
    knife(right.thigh, 1, high, from),
  ];
  // It reaches down over the bridge and into the tops, so a leg cut that severs
  // a casting does not also leave it loose: only the hip rules can refuse it.
  const chest = box([-8, 8], [-2, 2], [7.9, 20]);
  /** Hand over onto the one-piece casting and ship these cuts. */
  const shipped =
    (cuts: readonly ISectionCut[], seamed = false, ringed = true) =>
    () =>
      handOver(
        [
          surface(G.Lower, pelvisAndLegs(seamed, ringed)),
          surface(G.Upper, top(-1), top(1), chest),
        ],
        legs(4),
        'test studio',
        () => cuts,
      );

  it('lets a lost leg be cut off a pelvis cast in one with both legs', () => {
    expect(shipped(legs(4))).not.toThrow();
    expect(shipped(legs(4), true)).not.toThrow();
  });

  it('refuses a left leg cut through the hip armour', () => {
    expect(shipped(legs(11, 4))).toThrow(
      /test studio centre: losing left-thigh cuts a hip top or its casting/,
    );
  });

  it('refuses a right leg cut through the hip armour', () => {
    expect(shipped(legs(4, 11))).toThrow(
      /test studio centre: losing right-thigh cuts a hip top or its casting/,
    );
  });

  it('refuses a leg cut just above the waist', () => {
    expect(shipped(legs(10.1))).toThrow(
      /losing (left|right)-thigh cuts a hip top or its casting/,
    );
  });

  it('refuses an arm loss that also slices the leg casting', () => {
    expect(shipped([...legs(4), knife(right.arm, 1, 4)])).toThrow(
      /losing right-upper-arm cuts a hip top or its casting/,
    );
  });

  it('refuses a torso loss that also slices the hip armour', () => {
    expect(shipped([...legs(4), knife(right.torso, 1, 11)])).toThrow(
      /losing right-torso cuts a hip top or its casting/,
    );
  });

  it('refuses a leg cut that leaves the armour on a thin remnant', () => {
    // One unit under tops that are two units tall.
    expect(shipped(legs(9))).toThrow(
      /losing (left|right)-thigh cuts a hip top or its casting/,
    );
  });

  it.each([
    ['round the columns', 9.5, true],
    ['at the waist', 10, true],
    // The highest corner that goes is at 8, a whole top's height down.
    ['at the waist of plain columns', 10, false],
  ])(
    'refuses a thin remnant cut along edges the casting already has %s',
    (_, z, ringed) => {
      expect(shipped(legs(z), false, ringed)).toThrow(
        /losing (left|right)-thigh cuts a hip top or its casting/,
      );
    },
  );

  it('refuses a leg loss that takes a band out of the pelvis', () => {
    // The bridge keeps its corners above and below the band, not its area.
    const band = (top: number, x: readonly [number, number]): ISectionCut => ({
      ...knife(right.thigh, 1, top),
      bounds: { lo: [x[0], -5, 6], hi: [x[1], 5, 15] },
    });
    const refusal = /losing right-thigh cuts a hip top or its casting/;
    expect(shipped([...legs(4), band(6.5, [-1, 20])])).toThrow(refusal);
    // A slit on the far side alone, under a thousandth of the bridge's face.
    expect(shipped([...legs(4), band(6.01, [-1, -0.25])])).toThrow(refusal);
  });

  it('refuses a leg loss that also takes the pelvis or the other leg', () => {
    const refusal = /losing (left|right)-thigh cuts a hip top or its casting/;
    // Past the centre into the bridge, deep enough under the tops.
    expect(shipped(legs(7, 7, -1))).toThrow(refusal);
    // The whole of the other leg, under the bridge.
    expect(shipped([...legs(4), knife(right.thigh, 1, 4, -20)])).toThrow(
      /losing right-thigh cuts a hip top or its casting/,
    );
    // Up to the centre only, where the bridge has a joint: a face that
    // touches the centre stays too.
    expect(shipped(legs(7, 7, 0), true)).toThrow(refusal);
  });

  // A hull whose roof is missing over one thin strip on the right wall.
  const slotted = [
    ...box([-8, 3.995], [-2, 2], [14, 20]).slice(0, 10),
    ...box([3.995, 4.005], [-2, 2], [14, 20]).filter(
      (_, face) => face === 0 || face === 1 || (face >= 4 && face < 8),
    ),
    ...box([4.005, 8], [-2, 2], [14, 20]).filter(
      (_, face) => face < 8 || face >= 10,
    ),
  ];

  it('refuses a hand-over that leaves a loss open', () => {
    expect(() =>
      over(hips([top(-1), top(1), slotted]), plan, 'test studio'),
    ).toThrow(/test studio right-torso: \d+ open edges/);
  });

  it('leaves an unlisted body as it was', () => {
    const body = hips();
    const result = handOverHipTops(
      'atlas-as7-d',
      MountLevel.Studio,
      body,
      plan,
      () => plan,
    );
    expect(result.body).toBe(body);
    expect(result.cuts).toBe(plan);
  });
});
