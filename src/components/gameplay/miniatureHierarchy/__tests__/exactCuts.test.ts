/**
 * Cutting and placing a body gives the same bits in the same order as the
 * first, plainer versions of this code did. The marks below come from those.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { partsFromSurfaces } from '@/components/gameplay/miniatureAssets/decode';
import { merge } from '@/components/gameplay/miniatureAssets/surfaces';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';

import { segmentBodySurfaces } from '../bodySegmentation';
import {
  applyFrame,
  applyFrameToAll,
  type IFrame,
  rotateDirection,
} from '../frames';
import { SectionCutMode, type ISectionCut } from '../hardpoints';
import { capLoops2D, type Uv2 } from '../planarClip';
import { SectionId } from '../sectionHierarchy';
import {
  awkwardSurfaces,
  bits,
  type Block,
  numbers,
  surface,
} from './awkwardSurfaces';

const section = SectionId.LEFT_FOREARM;
const cut = (own: Partial<ISectionCut>): ISectionCut => ({
  section,
  group: G.Upper,
  mode: SectionCutMode.CLIP_AND_CAP,
  plane: { point: [0.5, 0, 0], normal: [1, 0, 0] },
  ...own,
});
const box = { lo: [-2, -2, -2], hi: [2, 2, 2] } as const;
const slope = {
  point: [0.1, -0.2, 0.3],
  normal: [0.6, 0, 0.8],
} as const;

it.each<[string, ISectionCut, string, number, number]>([
  ['across', cut({}), '6201d083b13dd123', 406, 36],
  ['along a slope', cut({ plane: slope }), '483c70672092089d', 483, 16],
  ['inside a box', cut({ bounds: box }), 'd5b001a34347fdfd', 54, 24],
  [
    'with the walls of a box',
    cut({ bounds: box, clipBounds: true }),
    '604d70056a37f058',
    184,
    64,
  ],
  [
    'along a slope with the walls of a box',
    cut({ plane: slope, bounds: box, clipBounds: true }),
    '1807e66760a52b03',
    276,
    27,
  ],
  [
    'shell by shell',
    cut({ mode: SectionCutMode.REMOVE_SHELLS }),
    '411dba54c225b36d',
    480,
    0,
  ],
  [
    'shell by shell inside a box',
    cut({ mode: SectionCutMode.REMOVE_SHELLS, plane: slope, bounds: box }),
    '41aabd79fb82d7dd',
    144,
    0,
  ],
])('cuts awkward surfaces %s', (_, own, mark, removed, caps) => {
  const result = segmentBodySurfaces(awkwardSurfaces(), [section], [own]);
  expect([
    bits(result.surfaces),
    result.removedTriangles,
    result.capTriangles,
  ]).toEqual([mark, removed, caps]);
});

it.each<[string, readonly ISectionCut[], string, number, number]>([
  ['across', [cut({})], '6201d083b13dd123', 406, 60],
  ['along a slope', [cut({ plane: slope })], '7573884ae3f55cdb', 483, 26],
  ['inside a box', [cut({ bounds: box })], 'd5b001a34347fdfd', 54, 48],
  [
    'through the middle',
    [cut({ plane: { point: [0, 0, 0], normal: [1, 0, 0] } })],
    'af45e6f5d9fae753',
    970,
    38,
  ],
  [
    'twice',
    [cut({}), cut({ section: SectionId.LEFT_TORSO, plane: slope })],
    '4852eecc2e55f0d1',
    615,
    46,
  ],
])('repairs the cut of awkward surfaces %s', (_, own, mark, removed, caps) => {
  const result = segmentBodySurfaces(
    awkwardSurfaces(),
    own.map((c) => c.section),
    own,
    { repair: true },
  );
  expect([
    bits(result.surfaces),
    result.removedTriangles,
    result.capTriangles,
  ]).toEqual([mark, removed, caps]);
});

describe('a surface that no cut reaches', () => {
  const [tidy] = [surface(G.Upper, M.Armor, [[-3, 0, 0, 1, 1, 1]])];
  const { positions, normals, indices } = tidy;
  /** Only the drawn vertices, in the order the triangles name them. */
  const written = (own: typeof tidy) => {
    const order = [...new Set(own.indices)];
    const pick = (list: Float32Array) =>
      Float32Array.from(
        order.flatMap((v) => [...list.slice(3 * v, 3 * v + 3)]),
      );
    return {
      ...own,
      positions: pick(own.positions),
      normals: pick(own.normals),
      indices: own.indices.map((v) => order.indexOf(v)),
    };
  };

  it.each([
    ['is tidy', tidy, true],
    [
      'starts at its last triangle',
      { ...tidy, indices: indices.toReversed() },
      false,
    ],
    [
      'leaves out its first side',
      { ...tidy, indices: indices.slice(6) },
      false,
    ],
    [
      'leaves out its last side',
      { ...tidy, indices: indices.slice(0, -6) },
      false,
    ],
    [
      'skips one vertex',
      { ...tidy, indices: indices.filter((_, i) => i < 9 || i > 11) },
      false,
    ],
    [
      'has one vertex too many',
      {
        ...tidy,
        positions: Float32Array.from([...positions, -9, 0, 0]),
        normals: Float32Array.from([...normals, 0, 0, 1]),
      },
      false,
    ],
  ])('is written in the order it is drawn when it %s', (_, own, same) => {
    const { surfaces } = segmentBodySurfaces([own], [section], [cut({})]);
    expect(bits(surfaces)).toBe(bits([written(own)]));
    expect(bits(surfaces) === bits([own])).toBe(same);
  });
});

describe('a panel beside a box', () => {
  // The cut takes a slice out of the hull. The panel sits on the hull, outside
  // the box but in the way of the cut's plane.
  const hull = surface(G.Upper, M.Armor, [[-1, -1, -1, 2, 2, 2]]);
  const own = cut({
    plane: { point: [0, 0, 0], normal: [1, 0, 0] },
    bounds: { lo: [-2, -0.5, -2], hi: [2, 0.5, 2] },
    clipBounds: true,
  });
  const after = (block: Block) => {
    const panel = surface(G.Upper, M.Trim, [block]);
    const { surfaces } = segmentBodySurfaces([hull, panel], [section], [own]);
    return [surfaces.find((s) => s.material === M.Trim), panel].map(bits);
  };

  it.each<[string, Block]>([
    ['a side', [-1, 1, -0.5, 2, 1, 1]],
    ['the line of an edge', [-1, 1, -1.5, 2, 1, 3]],
    ['no more than its box', [-0.5, 1, -0.5, 1, 1, 1]],
  ])('stays whole when it shares %s but no corner', (_, block) => {
    const [found, whole] = after(block);
    expect(found).toBe(whole);
  });

  it.each<[string, Block]>([
    ['its first corner', [-1, 1, -1, 3, 1, 1.5]],
    ['its last corner', [-1, -2, -0.5, 3, 1, 1.5]],
    ['a whole side', [-1, 1, -1, 2, 1, 2]],
  ])('is cut along when it shares %s', (_, block) => {
    const [found, whole] = after(block);
    expect(found).not.toBe(whole);
  });
});

it('caps a rim that two pieces share in the plane of the cut', () => {
  // Two blocks end to end, both open where they meet: the near one lacks its
  // last side, and the far one the side before that.
  const [near, far] = [-0.5, 0.5].map((x) =>
    surface(G.Upper, M.Armor, [[x, 0, 0, 1, 1, 1]]),
  );
  const ends = [
    {
      ...near,
      positions: near.positions.slice(0, -12),
      normals: near.normals.slice(0, -12),
      indices: near.indices.slice(0, -6),
    },
    { ...far, indices: far.indices.filter((_, i) => i < 24 || i > 29) },
  ];
  const { removedTriangles, capTriangles } = segmentBodySurfaces(
    ends,
    [section],
    [cut({})],
  );
  expect([removedTriangles, capTriangles]).toEqual([10, 2]);
});

describe('the memory of a cut', () => {
  const real = { Float32Array, Uint32Array, Int32Array };
  let made: number[] = [];
  const counted = <T extends (typeof real)[keyof typeof real]>(kind: T) =>
    new Proxy(kind, {
      construct(target, args, newTarget) {
        const list = Reflect.construct(target, args, newTarget);
        made.push(list.length);
        return list;
      },
    });
  afterEach(() => {
    Object.assign(globalThis, real);
  });

  // Larger than any body above, so that nothing kept from those can serve.
  const row = surface(
    G.Upper,
    M.Armor,
    Array.from({ length: 400 }, (_, i): Block => [0, 2 * i, 0, 1, 1, 1]),
  );
  // Only the walls of a box need the texts of points.
  const walls = { lo: [-2, -2, 0.3], hi: [2, 900, 0.7] } as const;

  it.each<[string, ISectionCut]>([
    ['one plane', cut({})],
    ['the walls of a box', cut({ bounds: walls, clipBounds: true })],
  ])('is let go after a cut along %s', (_, own) => {
    Object.assign(globalThis, {
      Float32Array: counted(Float32Array),
      Uint32Array: counted(Uint32Array),
      Int32Array: counted(Int32Array),
    });
    const [first, second] = [0, 1].map(() => {
      made = [];
      segmentBodySurfaces([row], [section], [own]);
      return made;
    });
    // What the first cut had kept, the second would not make again.
    expect(second).toEqual(first);
    expect(Math.max(...first)).toBeGreaterThan(row.positions.length);
  });
});

it('joins and centres awkward surfaces', () => {
  const body = awkwardSurfaces();
  expect([
    bits(merge([...body, ...body])),
    bits(partsFromSurfaces('awkward', body)),
  ]).toEqual(['a09f6174670b8182', 'c0108ade5297f2f1']);
});

it('caps any outline with the same triangles in the same order', () => {
  const next = numbers(77);
  const whole = (n: number) => Math.floor(next() * n);
  // Rings around a centre. Some corners lie on a grid, so that many are in
  // line or in one place, some rings cross themselves, and some are tiny.
  const ring = (count: number, size: number, at: number, grid: boolean) =>
    Array.from({ length: count }, (_, i): Uv2 => {
      const quarter = (4 * i) / count;
      const [side, along] = [Math.floor(quarter), quarter % 1];
      const [x, y] = [
        [1 - 2 * along, 1],
        [-1, 1 - 2 * along],
        [2 * along - 1, -1],
        [1, 2 * along - 1],
      ][side];
      const reach = size * (0.3 + next());
      return grid
        ? [at + Math.round(4 * x * reach) / 4, Math.round(4 * y * reach) / 4]
        : [at + x * reach, y * reach];
    });
  const caps = Array.from({ length: 300 }, (_, i) => {
    const size = i % 7 ? 4 : 1e-5;
    const points = [
      ...ring(4 + whole(60), size, 0, i % 3 === 0),
      // A hole runs the other way round.
      ...(i % 2 ? ring(8, size / 9, 0, false).reverse() : []),
    ];
    const outer = i % 2 ? points.length - 8 : points.length;
    const ids = points.map((_p, id) => id);
    return capLoops2D(
      [ids.slice(0, outer), ids.slice(outer)],
      (id) => points[id],
    );
  });
  expect(caps.flat().length).toBeGreaterThan(5000);
  expect(bits(caps)).toBe('1456319da184cbbf');
});

describe('placing a whole list', () => {
  const next = numbers(5);
  const list = Float32Array.from([
    ...[0, -0, 0, -0, -0, -0, 1e-45, -1e-45, 1e-38, 3e38, 1, -3e38],
    ...Array.from({ length: 600 }, () => next() * 40 - 20),
  ]);
  const frames: Readonly<Record<string, IFrame>> = {
    straight: {
      origin: [0, 0, 0],
      forward: [0, 1, 0],
      up: [0, 0, 1],
      scale: 1,
    },
    'at -0': {
      origin: [-0, -0, -0],
      forward: [-0, -1, -0],
      up: [0, 0, 1],
      scale: 1.3,
    },
    turned: {
      origin: [0.1, -2.7, 9.3],
      forward: [0.36, 0.48, 0.8],
      up: [-0.48, -0.64, 0.6],
      scale: 0.7,
    },
  };

  it.each(Object.entries(frames))(
    'matches placing each point alone: %s',
    (_, frame) => {
      for (const [kind, one] of [
        ['points', applyFrame],
        ['directions', rotateDirection],
      ] as const) {
        const expected = new Float32Array(list.length);
        for (let i = 0; i < list.length; i += 3)
          expected.set(one(frame, [list[i], list[i + 1], list[i + 2]]), i);
        expect(bits(applyFrameToAll(frame, list, kind))).toBe(bits(expected));
      }
    },
  );
});
