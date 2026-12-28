/**
 * The shared modelling helpers, on small made-up shapes.
 */
import * as frames from '@/components/gameplay/miniatureHierarchy/frames';
import * as sculpture from '@/components/gameplay/miniatureWorkshop/sculpture/mesh';

import { attachedGroups } from '../bodies/attach';
import { prism, rack } from '../bodies/concave';
import { hand } from '../bodies/hand';
import { bounds, check, shells, windingAt } from '../bodies/measure';
import {
  add,
  cross,
  dot,
  flip,
  lerp,
  mul,
  partList,
  sub,
  type Mesh,
  type Point2,
} from '../bodies/mesh';
import {
  ball,
  barrel,
  beam,
  box,
  collar,
  eachSide,
  extrude,
  facePart,
  frame,
  gun,
  mirrorX,
  mx,
  pairs,
  ring,
  side,
  slab,
  sx,
  turned,
  vents,
  xdrum,
  yaw,
  zdrum,
} from '../bodies/shapes';
import { block, drum, louvres, place } from '../bodies/solids';
import { encodeStl, readTriangles } from '../bodies/stlFile';
import * as paint from '../paintRegions';
import { cube } from './bodyShapes.test-support';

/** Closed, facing outward, every connected shell on its own. */
const expectSolid = (mesh: Mesh): void => {
  expect(mesh.length).toBeGreaterThan(0);
  for (const shell of shells(mesh)) {
    expect(check(shell.mesh).open).toBe(0);
    expect(check(shell.mesh).volume).toBeGreaterThan(0);
  }
};

const rounded = (values: readonly number[]): number[] =>
  values.map((v) => +v.toFixed(3) + 0);

describe('measuring', () => {
  it('measures a body without loading the gallery recipe registry', () => {
    jest.isolateModules(() => {
      jest.doMock('../recipes', () => {
        throw Error('A shape helper tried to load gallery recipes');
      });
      try {
        const { check: measure } =
          jest.requireActual<typeof import('../bodies/measure')>(
            '../bodies/measure',
          );
        expect(measure(cube()).open).toBe(0);
      } finally {
        jest.dontMock('../recipes');
      }
    });
  });

  it('tells a closed outward cube from a holed or inside-out one', () => {
    expect(check(cube())).toMatchObject({ open: 0 });
    expect(check(cube()).volume).toBeCloseTo(8);
    expect(check(cube().slice(1)).open).toBeGreaterThan(0);
    expect(check(cube().map(([a, b, c]) => [a, c, b])).volume).toBeCloseTo(-8);
  });

  it('separates shells that share no vertex', () => {
    const two = [...cube(), ...place(cube(), { at: [5, 0, 0] })];
    expect(shells(two)).toHaveLength(2);
    expect(bounds(two).size).toEqual([7, 2, 2]);
  });

  it('counts how often a mesh lies round a point, also along its edges', () => {
    const at = [-1, -0.5, 0, 0.5, 1];
    const inner = at.slice(1, 4);
    const hollow = flip(place(cube(), { scale: 0.75 }));
    for (const y of at)
      for (const z of at) {
        expect(windingAt(cube())([-3, y, z])).toBe(0);
        expect(windingAt(cube())([3, y, z])).toBe(0);
      }
    for (const y of inner)
      for (const z of inner) {
        expect(windingAt(cube())([0, y, z])).toBe(1);
        expect(windingAt([...cube(), ...cube()])([0, y, z])).toBe(2);
        expect(windingAt(flip(cube()))([0, y, z])).toBe(-1);
        expect(windingAt([...cube(), ...hollow])([0, y, z])).toBe(0);
        expect(windingAt([...cube(), ...hollow])([0.9, y, z])).toBe(1);
      }
  });

  it('groups shells that cross or enclose one another, not ones apart', () => {
    const apart = place(cube(), { at: [5, 0, 0] });
    const crossing = place(cube(), { at: [1.5, 0.5, 0.5] });
    const enclosed = place(cube(), { scale: 0.25 });
    expect(attachedGroups([...cube(), ...apart])).toHaveLength(2);
    expect(attachedGroups([...cube(), ...crossing])).toHaveLength(1);
    expect(attachedGroups([...cube(), ...enclosed])).toHaveLength(1);
  });

  it('counts bare contact as attached, but not a gap', () => {
    const resting = place(cube(), { at: [0.5, 0.5, 2] });
    const gap = place(cube(), { at: [0.5, 0.5, 2.01] });
    expect(attachedGroups([...cube(), ...resting])).toHaveLength(1);
    expect(attachedGroups([...cube(), ...gap])).toHaveLength(2);
  });

  it('counts contact at heights a double cannot hold exactly', () => {
    const apart = Array.from({ length: 60 }, (_, i) => {
      const [x, z] = [i * 0.37, 1 + i * 0.137];
      return [
        ...box(x, x + 4, 0, 4, 0, z),
        ...box(x + 1, x + 2, 1, 2, z, z + 1.3),
      ];
    }).filter((mesh) => attachedGroups(mesh).length !== 1);
    expect(apart).toHaveLength(0);
  });

  it('lists the shell with the most triangles first, not the largest', () => {
    const plain = place(cube(), { scale: 20 });
    const detailed = place(block(2, 3, 4), { at: [90, 0, 0] });
    expect(shells([...plain, ...detailed]).map((s) => s.mesh.length)).toEqual([
      detailed.length,
      plain.length,
    ]);
  });

  it('takes its vector arithmetic from the owners', () => {
    expect(dot).toBe(frames.dot);
    expect(cross).toBe(frames.cross);
    expect(add).toBe(sculpture.add);
    expect(sub).toBe(sculpture.sub);
    expect(mul).toBe(sculpture.mul);
    expect(lerp).toBe(paint.lerp);
  });
});

describe('solids', () => {
  it('are closed and face outward', () => {
    for (const mesh of [
      block(2, 3, 4),
      block(2, 3, 4, 0.5, { top: 0.5, front: 0.5 }),
      drum(2, 1),
      louvres(4, 4, 3),
    ])
      expectSolid(mesh);
  });

  it('keep faces outward when placed or mirrored', () => {
    const shape = block(2, 3, 4);
    const moved = place(shape, { at: [10, 0, 0], rot: [0, 0, 90] });
    expect(rounded(bounds(moved).lo)).toEqual([8.5, -1, -2]);
    expectSolid(moved);
    expectSolid(place(shape, { scale: [-1, 1, 1] }));
  });
});

describe('shapes', () => {
  it('are closed and face outward', () => {
    const profile: Point2[] = [
      [0, 0],
      [2, 0],
      [1, 2],
      [0, 2],
    ];
    for (const mesh of [
      beam([0, 0, 0], [1, 2, 8], [3, 3]),
      slab([
        [0, -2, 2, -2, 2],
        [3, -1, 1, -1, 1],
      ]),
      box(0, 2, 0, 3, 0, 4),
      side(-1, [
        [1, 0, 0],
        [3, 0, 0],
        [1, 2, 0],
        [1, 0, 2],
      ]),
      extrude(
        [
          [0, 0],
          [4, 0],
          [2, 3],
        ],
        0,
        2,
      ),
      xdrum([0, 0, 0], 2, 3, -1),
      zdrum([0, 0, 0], 2, 3),
      turned([0, 0, 0], profile),
      ball([0, 0, 0], 2),
      collar(0, 0, 0, 3, 2),
      gun(0, 0, 0, profile),
      ring(2, 3, 1, 0.2, 8),
      barrel(1, 6, 1.3, 0.6, 12),
      vents([0, 0, 0], 4, 4, 3),
      ...frame(0, 6, 0, 6, 0, 1),
    ])
      expectSolid(mesh);
  });

  it('run a beam straight along X, either way', () => {
    for (const mesh of [
      beam([0, 0, 0], [8, 0, 0], [3, 4]),
      beam([8, 0, 0], [0, 0, 0], [3, 4]),
    ]) {
      expectSolid(mesh);
      // Width runs along Y and depth along Z.
      expect(rounded(bounds(mesh).size)).toEqual([8, 3, 4]);
    }
  });

  it('keeps width and depth in place on a nearly level beam', () => {
    for (const mesh of [
      beam([0, 0, 0], [8, 0, 0.01], [3, 4]),
      beam([8, 0, 0.01], [0, 0, 0], [3, 4]),
    ]) {
      expectSolid(mesh);
      const [, width, depth] = bounds(mesh).size;
      expect(width).toBeCloseTo(3);
      expect(depth).toBeCloseTo(4, 1);
    }
  });

  it('keeps thin plates and rods the size they were asked for', () => {
    const square: Point2[] = [
      [0, 0],
      [4, 0],
      [4, 4],
      [0, 4],
    ];
    for (const thickness of [0.3, 0.5, 0.6, 2]) {
      const plate = extrude(square, 0, thickness);
      expectSolid(plate);
      expect(rounded(bounds(plate).size)).toEqual([4, thickness, 4]);
    }
    for (const width of [0.2, 0.3, 0.35, 1]) {
      const rod = beam([0, 0, 0], [0, 0, 8], [width, width]);
      expectSolid(rod);
      expect(rounded(bounds(rod).size)).toEqual([width, width, 8]);
    }
  });

  it('refuses spans and radii that would turn a shape over', () => {
    const outline: Point2[] = [
      [0, 0],
      [4, 0],
      [2, 3],
    ];
    const reversed: [string, () => unknown][] = [
      ['block: size -3 x 3 x 4', () => box(5, 2, 0, 3, 0, 4)],
      ['block: size', () => block(2, 0, 2)],
      ['block: size', () => frame(6, 0, 0, 6, 0, 1)],
      ['block: size', () => frame(0, 6, 6, 0, 0, 1)],
      [
        'slab: spans 2..-2, -2..2',
        () =>
          slab([
            [0, 2, -2, -2, 2],
            [3, 2, -2, -2, 2],
          ]),
      ],
      ['rack: spans 8..0', () => rack(8, 0, 0, 4, 0, 8, [[4, 4, 1]])],
      ['extrude: span 2..0', () => extrude(outline, 2, 0)],
      ['prism: span 2..0', () => prism(outline, 2, 0)],
      ['prism: span 1..1', () => prism(outline, 1, 1)],
      ['beam: no length at 1, 2, 3', () => beam([1, 2, 3], [1, 2, 3], [3, 3])],
      ['collar: radii 1.5 and 2 leave no wall', () => collar(0, 0, 0, 2, 1.5)],
      ['collar: radii 3 and 2 leave no wall', () => collar(0, 0, 0, 2, 3)],
    ];
    for (const [message, build] of reversed) expect(build).toThrow(message);
  });

  it('place spans, drums and turns where they say', () => {
    expect(rounded(bounds(box(1, 2, 3, 5, 7, 11)).lo)).toEqual([1, 3, 7]);
    expect(rounded(bounds(box(1, 2, 3, 5, 7, 11)).hi)).toEqual([2, 5, 11]);
    expect(sx(-1, 2, 5)).toEqual([-5, -2]);
    expect(mx(-1)([3, 4, 5])).toEqual([-3, 4, 5]);
    const sides: string[] = [];
    eachSide((s, tag) => sides.push(`${s}${tag}`));
    expect(sides).toEqual(['1-right', '-1-left']);
    // A quarter turn swings the front (+Y) to the unit's right (+X).
    const turnedRight = yaw(box(-1, 1, 4, 6, 0, 1), 0, 0, 90);
    expect(rounded(bounds(turnedRight).lo)).toEqual([4, -1, 0]);
    expect(rounded(bounds(zdrum([0, 0, 10], 2, 4)).lo)).toEqual([-2, -2, 8]);
    const inward = bounds(xdrum([0, 0, 0], 2, 4, -1));
    expect([inward.lo[0], inward.hi[0]].map((v) => +v.toFixed(3))).toEqual([
      -2, 2,
    ]);
  });
});

describe('placing a part', () => {
  // Its front is at y 4 and its top at z 3.
  const lug = (): Mesh => box(-1, 1, 0, 4, 0, 3, 0);
  const span = (mesh: Mesh): number[][] => {
    const { lo, hi } = bounds(mesh);
    return [rounded(lo), rounded(hi)];
  };

  it('turns its front along a direction and keeps its top up', () => {
    const at = [5, 0, 0] as const;
    expect(span(facePart(at, [0, -2, 0], lug()))).toEqual([
      [4, -4, 0],
      [6, 0, 3],
    ]);
    expect(span(facePart(at, [7, 0, 0], lug()))).toEqual([
      [5, -1, 0],
      [9, 1, 3],
    ]);
    const slanted = facePart(at, [0, 3, 4], lug());
    expectSolid(slanted);
    expect(rounded(bounds(slanted).hi)).toEqual([6, 2.4, 5]);
  });

  it('leans the top forward on a part that faces up, or as told', () => {
    const at = [0, 0, 0] as const;
    expect(span(facePart(at, [0, 0, 1], lug()))).toEqual([
      [-1, 0, 0],
      [1, 3, 4],
    ]);
    expect(span(facePart(at, [0, 0, 1], lug(), [1, 0, 0]))).toEqual([
      [0, -1, 0],
      [3, 1, 4],
    ]);
  });

  it('makes a pair of one part, mirrored and still facing outward', () => {
    const made = new Map<string, Mesh>();
    const add = (name: string, mesh: Mesh): void => void made.set(name, mesh);
    pairs(add)('lug', box(2, 5, 0, 1, 0, 1));
    pairs(add, [' R', ' L'])('lug', box(2, 5, 0, 1, 0, 1));
    expect([...made.keys()]).toEqual([
      'lug-right',
      'lug-left',
      'lug R',
      'lug L',
    ]);
    for (const [name, mesh] of made) {
      expectSolid(mesh);
      expect(bounds(mesh).lo[0]).toBeCloseTo(/L|left/.test(name) ? -5 : 2);
    }
    expect(span(mirrorX(box(2, 5, 0, 1, 0, 1)))).toEqual([
      [-5, 0, 0],
      [-2, 1, 1],
    ]);
  });
});

describe('single shells', () => {
  it('sinks real tubes into a missile box', () => {
    const solid = rack(0, 8, 0, 4, 0, 8, []);
    const tubed = rack(0, 8, 0, 4, 0, 8, [[4, 4, 2]], 2);
    expectSolid(tubed);
    expect(shells(tubed)).toHaveLength(1);
    // A 14-sided tube of radius 2 and depth 2.
    const tube = 0.5 * 14 * 4 * Math.sin((2 * Math.PI) / 14) * 2;
    expect(check(solid).volume - check(tubed).volume).toBeCloseTo(tube);
  });

  it('refuses a tube with no depth or one that comes out of the back', () => {
    for (const depth of [0, 4, 5])
      expect(() => rack(0, 8, 0, 4, 0, 8, [[4, 4, 2]], depth)).toThrow(
        `tube depth ${depth} must be more than 0 and less than the box depth 4`,
      );
    expectSolid(rack(0, 8, 0, 4, 0, 8, [[4, 4, 2]], 3.9));
  });

  it('extrudes a concave outline', () => {
    const notched: Point2[] = [
      [0, 0],
      [4, 0],
      [4, 4],
      [2, 1],
      [0, 4],
    ];
    const mesh = prism(notched, 0, 3);
    expectSolid(mesh);
    expect(check(mesh).volume).toBeCloseTo(30);
  });
});

describe('STL output', () => {
  it('writes the same bytes each time, without triangles the reader drops', () => {
    const needle: Mesh = [
      [
        [0, 0, 0],
        [0, 0, 1e-6],
        [2, 2, 2],
      ],
    ];
    const file = encodeStl([...cube(), ...needle]);
    expect(file.triangles).toBe(cube().length);
    expect(file.bytes).toHaveLength(84 + 50 * cube().length);
    expect(encodeStl([...cube(), ...needle]).sha256).toBe(file.sha256);
  });

  it('keeps a triangle with no area that closes a split edge', () => {
    const [[a, b, c], ...rest] = cube();
    const middle = lerp(a, b, 0.5);
    const split: Mesh = [
      [a, middle, c],
      [middle, b, c],
      [a, b, middle],
      ...rest,
    ];
    expect(check(split).open).toBe(0);
    const read = readTriangles(encodeStl(split).bytes);
    expect(read).toHaveLength(split.length);
    expect(check(read).open).toBe(0);
  });

  it('refuses a coordinate that is not a finite number', () => {
    for (const x of [NaN, Infinity])
      expect(() => encodeStl(place(cube(), { at: [x, 0, 0] }))).toThrow(
        'a coordinate is not a finite number',
      );
  });

  it('reads back as the same closed solid', () => {
    const read = readTriangles(encodeStl(cube()).bytes);
    expectSolid(read);
    expect(check(read).volume).toBeCloseTo(8);
  });
});

describe('hand', () => {
  it('has five fingers, mirrored for the left', () => {
    const [right, left] = ([1, -1] as const).map((s) => {
      const { parts, part } = partList();
      hand([10, 0, 20], s, part);
      const fingers = parts.filter((p) => p.name.endsWith('-base'));
      expect(fingers).toHaveLength(5);
      for (const p of parts) expectSolid(p.mesh);
      return parts.map((p) => bounds(p.mesh));
    });
    expect(right.every(({ lo }) => lo[0] > 0)).toBe(true);
    // Part by part: a palm left on the right side has the same volume.
    left.forEach(({ lo, hi }, i) => {
      const other = right[i];
      expect(rounded(lo)).toEqual(
        rounded([-other.hi[0], other.lo[1], other.lo[2]]),
      );
      expect(rounded(hi)).toEqual(
        rounded([-other.lo[0], other.hi[1], other.hi[2]]),
      );
    });
  });
});
