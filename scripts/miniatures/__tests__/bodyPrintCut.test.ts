/**
 * Cutting and closing a downloaded print, on small made-up shapes.
 */
import { bounds, check, shells } from '../bodies/measure';
import {
  dot,
  flip,
  mapVertices,
  mul,
  sub,
  unit,
  weldKey,
  type Mesh,
  type Vec3,
} from '../bodies/mesh';
import {
  closeGaps,
  crossings,
  keepBehind,
  mergeNear,
  pickShells,
  planeCut,
  tubeEnd,
  upright,
} from '../bodies/printCut';
import { box, facePart } from '../bodies/shapes';
import { hull, lathe } from '../bodies/solids';
import { gridBox, written } from './bodyShapes.test-support';

type Forward = Parameters<typeof upright>[1];
const cube = (): Mesh => box(-2, 2, -2, 2, -2, 2, 0);

describe('standing a print up', () => {
  // A wedge whose thin end points forward, turned into each way a file faces.
  const wedge: Mesh = mapVertices(box(-1, 1, -3, 5, 0, 4, 0), ([x, y, z]) => [
    y > 0 ? x / 2 : x,
    y,
    z,
  ]);
  const FACED: Record<Forward, (p: Vec3) => Vec3> = {
    '+y': (p) => p,
    '-y': ([x, y, z]) => [-x, -y, z],
    '+x': ([x, y, z]) => [y, -x, z],
    '-x': ([x, y, z]) => [-y, x, z],
  };

  it.each(Object.keys(FACED) as Forward[])(
    'turns one that faces %s to the front, 100 tall over its middle',
    (forward) => {
      const file = mapVertices(wedge, (p) => {
        const [x, y, z] = FACED[forward](p);
        return [x + 7, y - 9, z + 3];
      });
      const stood = upright(file, forward);
      const { lo, hi } = bounds(stood);
      [-25, -100, 0].forEach((v, i) => expect(lo[i]).toBeCloseTo(v, 6));
      [25, 100, 100].forEach((v, i) => expect(hi[i]).toBeCloseTo(v, 6));
      const front = stood.flat().filter((p) => p[1] > 99);
      expect(Math.max(...front.map((p) => p[0]))).toBeCloseTo(12.5, 6);
      expect(check(stood).volume).toBeGreaterThan(0);
    },
  );

  // A strut is joined to the uncut shell's corners and must still meet them in
  // the piece that is left, which is rounded once more on the way.
  it('leaves corners that stay equal to those of a piece cut from it', () => {
    // Leaning, so that hardly two corners share a coordinate.
    const leaning = mapVertices(
      gridBox([0, 0, 0], [7, 9, 13], () => 12),
      ([x, y, z]) => [x + 0.137 * y, y + 0.219 * z, z + 0.173 * x],
    );
    const stood = upright(leaning, '-y');
    const corners = new Set(stood.flat().map(weldKey));
    const left = keepBehind(stood, [0, 0, 55], [0, 0, 1]).flat();
    const below = left.filter((p) => p[2] < 54.9);
    expect(below.length).toBeGreaterThan(1000);
    expect(below.filter((p) => !corners.has(weldKey(p)))).toEqual([]);
  });
});

describe('picking the shells of a print', () => {
  const [low, high] = [0, 9].map((z) => box(0, 1, 0, 1, z, z + 1));
  const picker = () => pickShells('Rook', [...low, ...high]);

  it('takes each shell once and keeps the others', () => {
    const { take, rest } = picker();
    expect(take('top', ({ lo }) => lo[2] > 5)).toHaveLength(high.length);
    expect(rest()).toHaveLength(1);
    expect(bounds(rest()[0]).hi[2]).toBe(1);
    expect(() => take('top', ({ lo }) => lo[2] > 5)).toThrow(
      'Rook print: 0 shells look like the top',
    );
  });

  it('refuses to choose between two that fit', () => {
    expect(() => picker().take('top', () => true)).toThrow(
      'Rook print: 2 shells look like the top',
    );
  });
});

describe('picking shells that differ only by place', () => {
  const stack = [3, 6, 0].flatMap((z) => box(0, 1, 0, 1, z, z + 1));
  const height = ({ lo }: { lo: Vec3 }): number => lo[2];

  it('hands them out by rank, whatever their order in the file', () => {
    const { takeRow, rest } = pickShells('Rook', stack);
    const [low, high] = takeRow(['low', 'high'], (s) => s.lo[2] < 5, height);
    expect([low, high].map((m) => bounds(m).lo[2])).toEqual([0, 3]);
    expect(rest().map((m) => bounds(m).lo[2])).toEqual([6]);
  });

  it('refuses one too few or one too many, and names them all', () => {
    const { takeRow, rest } = pickShells('Rook', stack);
    for (const names of [
      ['a', 'b'],
      ['a', 'b', 'c', 'd'],
    ])
      expect(() => takeRow(names, () => true, height)).toThrow(
        `Rook print: 3 shells look like the ${names.join(', ')}`,
      );
    expect(rest()).toHaveLength(3);
  });

  it('refuses a rank that does not tell two of them apart', () => {
    for (const rank of [() => 1, () => NaN]) {
      const { takeRow, rest } = pickShells('Rook', stack);
      expect(() => takeRow(['a', 'b', 'c'], () => true, rank)).toThrow(
        'Rook print: no telling apart the a, b, c',
      );
      expect(rest()).toHaveLength(3);
    }
  });
});

describe('where a triangle crosses a plane', () => {
  const triangle: Mesh[number] = [
    [0, 0, 0],
    [4, 0, 0],
    [0, 0, 2],
  ];

  it('gives the two points on its edges, or none', () => {
    // The offset belongs to the normal as it is given, whatever its length.
    expect(crossings(triangle, [0, 0, 2], 1)).toEqual([
      [3, 0, 0.5],
      [0, 0, 0.5],
    ]);
    expect(crossings(triangle, [0, 0, 2], 5)).toEqual([]);
    // One that lies in the plane is not crossed by it.
    expect(crossings(triangle, [0, 1, 0], 0)).toEqual([]);
  });
});

describe('measuring the end of a tube', () => {
  const AXIS = unit([0.2, -1, 0.35]);
  const END: Vec3 = [3, -7, 11];
  /** A tube along +Y that ends at the origin, laid along the axis. */
  const laid = (shape: (p: Vec3) => Vec3 = (p) => p): Mesh =>
    facePart(
      END,
      AXIS,
      mapVertices(
        lathe(
          [
            [0, -20],
            ...[-20, -14, -9, -2, 0].map((y): [number, number] => [2, y]),
            [0, 0],
          ],
          12,
        ),
        shape,
      ),
    );
  const measure = (mesh: Mesh, depths: [number, number] = [4, 12]) =>
    tubeEnd('pipe', mesh, [0, -1, 0], depths);
  const off = (a: Vec3, b: Vec3): number => Math.hypot(...sub(a, b));

  it('finds the axis and the tip, given only roughly where it points', () => {
    const { axis, tip } = measure(laid());
    expect(off(axis, AXIS)).toBeLessThan(1e-6);
    expect(off(tip, END)).toBeLessThan(1e-6);
  });

  it('is not misled by a slanted end', () => {
    const { axis, tip } = measure(
      laid(([x, y, z]) => [x, y === 0 ? 0.8 * x : y, z]),
    );
    expect(off(axis, AXIS)).toBeLessThan(1e-6);
    // Level with the long side.
    const past = sub(tip, END);
    expect(off(past, mul(AXIS, dot(past, AXIS)))).toBeLessThan(1e-6);
    expect(dot(past, AXIS)).toBeCloseTo(1.6, 6);
  });

  it.each<[string, Mesh, [number, number]]>([
    [
      'narrows',
      laid(([x, y, z]) => [x * (1 - y / 40), y, z * (1 - y / 40)]),
      [4, 12],
    ],
    ['is shorter than the depth', laid(), [4, 25]],
  ])('refuses a tube that %s', (_, mesh, depths) => {
    expect(() => measure(mesh, depths)).toThrow(
      'the pipe has no straight end to measure an axis on',
    );
  });
});

describe('cutting at a plane', () => {
  it('keeps the side the normal points away from, and closes the cut', () => {
    const half = keepBehind(cube(), [0, 0, 0.5], [0, 0, 1]);
    expect(bounds(half).hi[2]).toBeCloseTo(0.5, 6);
    expect(check(half).open).toBe(0);
    expect(check(half).volume).toBeCloseTo(4 * 4 * 2.5, 4);
  });

  // A step whose tread lies on the plane; a solid inside another; a cavity,
  // whose wall faces inward; two solids that cross.
  it.each<[string, Mesh, number, number]>([
    [
      'through a flat face of the shell',
      [
        [0, 0, 0],
        [4, 0, 0],
        [4, 0, 2],
        [2, 0, 2],
        [2, 0, 6],
        [0, 0, 6],
      ].flatMap(([x, , z], i, outline): Mesh => {
        const [u, , w] = outline[(i + 1) % outline.length];
        // Two convex halves of each end, and the wall under this edge.
        const ends: Mesh = [
          [
            [0, 0, 0],
            [x, 0, z],
            [u, 0, w],
          ],
          [
            [0, 4, 0],
            [u, 4, w],
            [x, 4, z],
          ],
        ];
        return [
          ...(i > 0 && i < 5 ? ends : []),
          [
            [x, 0, z],
            [x, 4, z],
            [u, 4, w],
          ],
          [
            [x, 0, z],
            [u, 4, w],
            [u, 0, w],
          ],
        ];
      }),
      32,
      32,
    ],
    [
      'through a shell inside another',
      [...box(0, 4, 0, 4, 0, 4, 0), ...box(1, 3, 1, 3, 1, 3, 0)],
      36,
      36,
    ],
    [
      'through a cavity',
      [...box(0, 4, 0, 4, 0, 4, 0), ...flip(box(1, 3, 1, 3, 1, 3, 0))],
      28,
      28,
    ],
    [
      'through two shells that cross',
      [...box(0, 4, 0, 4, 0, 4, 0), ...box(3, 6, 1, 3, 1, 3, 0)],
      38,
      38,
    ],
  ])('closes a cut %s', (_, solid, under, over) => {
    for (const [normal, volume] of [
      [1, under],
      [-1, over],
    ]) {
      const kept = keepBehind(solid, [0, 0, 2], [0, 0, normal]);
      expect(check(written(kept)).open).toBe(0);
      expect(check(kept).volume).toBeCloseTo(volume, 4);
    }
  });

  it('gives the plane by its normal and offset, not only upright ones', () => {
    for (const [normal, offset] of [
      [[0, 0.35, 0.94], 56.2],
      [[-2, 0, 0], 5],
    ] as const) {
      const [point, side] = planeCut(normal, offset);
      expect(dot(normal, point)).toBeCloseTo(offset, 9);
      expect(side).toEqual(normal);
    }
  });

  it('counts a corner within the given tolerance as on the plane', () => {
    // The top slopes from z 2 up to z 3, so only its low edge is near the cut.
    const solid = mapVertices(cube(), ([x, y, z]) => [
      x,
      y,
      x > 0 && z > 0 ? 3 : z,
    ]);
    const cut = (tolerance?: number): number =>
      bounds(keepBehind(solid, [0, 0, 1.995], [0, 0, 1], tolerance)).hi[2];
    expect(cut()).toBeCloseTo(1.995, 4);
    expect(cut(0.01)).toBeCloseTo(2, 4);
  });
});

describe('merging near corners', () => {
  // Two faces of a tetrahedron are split at z, which lies within reach of a
  // and, once b has been seen, of b too: every z must go to the same corner.
  it('does not tear the mesh', () => {
    const a: Vec3 = [1.8, 0, 0];
    const z: Vec3 = [0.9, 0, 0];
    const b: Vec3 = [0, 0, 0];
    const c: Vec3 = [0, 10, 0];
    const d: Vec3 = [0, 0, 10];
    const merged = mergeNear(
      [
        [a, z, c],
        [z, b, c],
        [a, d, z],
        [z, d, b],
        [a, c, d],
        [b, d, c],
      ],
      1,
    );
    expect(merged).toHaveLength(4);
    expect(check(merged).open).toBe(0);
  });
});

describe('merging corners the file holds as equal', () => {
  it('sends them to one place, though their digits differ', () => {
    // The corner at x 0.02 has other digits in two of its faces, and only one
    // spelling lies within reach of the corner at 0.
    const near = [0.0199992, 0.0200008];
    const solid = hull([
      [0, 0, 0],
      [0.02, 0, 0],
      [1, 5, 0],
      [1, 0, 5],
    ]).map((t, i) =>
      t.map((p): Vec3 => (p[0] === 0.02 ? [near[i % 2], 0, 0] : p)),
    ) as Mesh;
    expect(new Set(solid.flat().map((p) => p[0])).size).toBe(4);
    expect(check(solid).open).toBe(0);
    expect(check(mergeNear(solid, 0.02)).open).toBe(0);
  });
});

describe('closing gaps', () => {
  const onTop = (t: Mesh[number]): boolean => t.every((p) => p[2] === 2);

  it('puts a lid on an open shell, facing outward', () => {
    const open = cube().filter((t) => !onTop(t));
    expect(check(open).open).toBe(4);
    const closed = closeGaps(open);
    expect(check(written(closed)).open).toBe(0);
    expect(check(closed).volume).toBeCloseTo(64, 1);
  });

  it('leaves a closed shell alone', () => {
    expect(closeGaps(cube())).toHaveLength(cube().length);
  });

  it('closes two gaps that run along one edge the same way', () => {
    // Two boxes that touch along an upright edge, each without the wall there.
    const open = [box(0, 2, 0, 2, 0, 2, 0), box(2, 4, 2, 4, 0, 2, 0)].flatMap(
      (mesh) => mesh.filter((t) => !t.every((p) => p[0] === 2)),
    );
    const closed = closeGaps(open);
    expect(check(written(closed)).open).toBe(0);
    expect(closed).toHaveLength(open.length + 8);
  });

  it('gives each of two gaps that share a corner a lid of its own', () => {
    // Two square holes in the top meet at its middle.
    const grid = [-2, 0, 2];
    const top: Mesh = [
      [0, 1],
      [1, 0],
    ].flatMap(([i, j]): Mesh => {
      const [a, b, c, d] = [
        [i, j],
        [i + 1, j],
        [i + 1, j + 1],
        [i, j + 1],
      ].map(([k, l]): Vec3 => [grid[k], grid[l], 2]);
      return [
        [a, b, c],
        [a, c, d],
      ];
    });
    const middles: Record<string, Vec3> = {
      '-2,-2>2,-2': [0, -2, 2],
      '2,-2>2,2': [2, 0, 2],
      '2,2>-2,2': [0, 2, 2],
      '-2,2>-2,-2': [-2, 0, 2],
    };
    // The walls meet the top at the middles of its edges too.
    const walls = cube()
      .filter((t) => !onTop(t))
      .flatMap((t): Mesh => {
        for (let i = 0; i < 3; i++) {
          const [p, q, r] = [t[i], t[(i + 1) % 3], t[(i + 2) % 3]];
          const m =
            p[2] === 2 && q[2] === 2
              ? middles[`${q[0]},${q[1]}>${p[0]},${p[1]}`]
              : undefined;
          if (m)
            return [
              [p, m, r],
              [m, q, r],
            ];
        }
        return [t];
      });
    const open = [...walls, ...top];
    expect(check(open).open).toBe(8);
    // Which way the walk leaves the shared corner depends on the order of the
    // triangles, so the file may start at any of them.
    for (let first = 0; first < open.length; first++) {
      const closed = closeGaps([...open.slice(first), ...open.slice(0, first)]);
      expect(check(written(closed)).open).toBe(0);
      expect(shells(closed)).toHaveLength(1);
      expect(closed).toHaveLength(open.length + 8);
      // Each fans from its own middle, not both from the corner between them.
      const lids = closed.slice(-8).map(([, , point]) => point);
      for (const at of [-1, 1])
        expect(
          lids.filter(([x, y]) => Math.hypot(x - at, y - at) < 0.1),
        ).toHaveLength(4);
    }
  });
});
