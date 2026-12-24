/**
 * The build command for bodies modelled in code, on made-up bodies.
 */
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  brokenParts,
  buildBody,
  fromPrint,
  repeatedParts,
  type IBodyEntry,
} from '../bodies/build';
import { prism } from '../bodies/concave';
import {
  flip,
  lerp,
  type IPart,
  type Mesh,
  type Point2,
  type Vec3,
} from '../bodies/mesh';
import { box } from '../bodies/shapes';
import { hull, place } from '../bodies/solids';
import { encodeStl } from '../bodies/stlFile';
import { cube, separateWeapons } from './bodyShapes.test-support';

/** Four triangles that double one square, each side along its own diagonal. */
const sheet = (): Mesh =>
  place(
    hull([
      [0, 0, 0],
      [2, 0, 1],
      [2, 2, 0],
      [0, 2, 1],
    ]),
    { scale: [1, 1, 0] },
  );

/** A cube as tall as a body, standing on the ground. */
const tall = (): Mesh => place(cube(), { at: [0, 0, 50], scale: 50 });

let dir = '';
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'body-'));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const buildParts = (parts: IPart[], name = 'out.stl'): string =>
  buildBody('test', join(dir, name), [], { test: { make: () => parts } });

/** A square with corners rounded in `steps`, `half` from its middle to a side. */
const roundedSquare = (half: number, radius: number, steps: number): Point2[] =>
  [
    [1, 1],
    [-1, 1],
    [-1, -1],
    [1, -1],
  ].flatMap(([x, y], corner) =>
    Array.from({ length: steps + 1 }, (_, i): Point2 => {
      const turn = ((corner + i / steps) * Math.PI) / 2;
      return [
        x * (half - radius) + radius * Math.cos(turn),
        y * (half - radius) + radius * Math.sin(turn),
      ];
    }),
  );

/** A block whose top is drawn down in a funnel, with its tip `depth` below the
 * floor. `share` of each side of the funnel is the tip's own triangle. */
const dented = (
  width: number,
  height: number,
  depth: number,
  share: number,
): Mesh => {
  const tip: Vec3 = [width / 2, width / 2, -depth];
  const at = [0, 1, 2, 3].map((i) => {
    const x = i === 1 || i === 2 ? width : 0;
    const y = i > 1 ? width : 0;
    const top: Vec3 = [x, y, height];
    return { floor: [x, y, 0] as Vec3, top, near: lerp(tip, top, share) };
  });
  return [
    [at[0].floor, at[2].floor, at[1].floor],
    [at[0].floor, at[3].floor, at[2].floor],
    ...at.flatMap((a, i): Mesh => {
      const b = at[(i + 1) % 4];
      return [
        [a.floor, b.floor, b.top],
        [a.floor, b.top, a.top],
        [a.top, b.top, b.near],
        [a.top, b.near, a.near],
        [a.near, b.near, tip],
      ];
    }),
  ];
};

it('checks every solid of a part, not only the total volume', () => {
  // Smaller than the cube they join, so that the volumes never cancel.
  const inverted = (at: Vec3, scale: number | Vec3): Mesh =>
    flip(place(cube(), { at, scale }));
  const pair = [...cube(), ...place(cube(), { at: [2, 0, 0] })];
  const meshes: Record<string, Mesh> = {
    good: cube(),
    'good, meeting at a face': pair,
    'good, with a flat fold': [
      ...cube(),
      ...place(sheet(), { at: [1, 1, 1], rot: [20, 0, 0] }),
    ],
    'good, meeting at an edge': [
      ...cube(),
      ...place(cube(), { at: [2, 2, 0] }),
    ],
    apart: [...cube(), ...inverted([5, 0, 0], 0.5)],
    'sharing a corner': [...cube(), ...inverted([1.5, 1.5, 1.5], 0.5)],
    'sharing an edge': [...cube(), ...inverted([1.5, 1.5, 0], [0.5, 0.5, 1])],
  };
  // Each pair shares a face, and the pairs share one corner.
  const small = place(pair, { at: [3.5, 1.5, 1.5], scale: 0.5 });
  meshes['good pairs sharing a corner'] = [...pair, ...small];
  meshes['pairs sharing a corner'] = [...pair, ...flip(small)];
  const beside = place(pair, { at: [0.5, 1.5, 0], scale: [0.5, 0.5, 1] });
  meshes['good pairs sharing an edge of their contacts'] = [...pair, ...beside];
  meshes['pairs sharing an edge of their contacts'] = [
    ...pair,
    ...flip(beside),
  ];
  // Each turn splits the shared face, and orders its edges, in another way.
  for (const turn of [90, 180, 270]) {
    const plate = place(cube(), {
      at: [1.5, 0, 0],
      rot: [turn, 0, 0],
      scale: [0.5, 1, 1],
    });
    meshes[`good plate turned ${turn}`] = [...cube(), ...plate];
    meshes[`plate turned ${turn}`] = [...cube(), ...flip(plate)];
  }
  // Two wedges share an edge, and two of their faces are all but level: closer
  // than an eye can tell, further apart than rounding moves them.
  const wedge = (p: Vec3, q: Vec3): Mesh =>
    hull([[0, 0, 0], [0, 0, 100], p, q]);
  const right = wedge([4, 0, 0], [0, 4, 0]);
  const left = wedge([-0.001, 2, 0], [-2, 0, 0]);
  meshes['good wedges, nearly level'] = [...right, ...left];
  meshes['wedges, nearly level'] = [...right, ...flip(left)];
  meshes['wedges, nearly level, bad one first'] = [...flip(left), ...right];
  // Two pairs round one edge, each sharing a face. The gap between the pairs is
  // so narrow that it could be rounding, which would hide the bad wedge.
  const spoke = (deg: number): Vec3 => [
    4 * Math.cos((deg * Math.PI) / 180),
    4 * Math.sin((deg * Math.PI) / 180),
    0,
  ];
  const [one, two, three, four] = [0, 30, 60.02, 90.02].map((deg) =>
    wedge(spoke(deg), spoke(deg + 30)),
  );
  meshes['good pairs a hair apart'] = [...one, ...two, ...three, ...four];
  meshes['pairs a hair apart'] = [...one, ...flip(two), ...three, ...four];
  // Rounding tilts the two copies of a shared face apart, each in its own way.
  const tilted = { rot: [31, 47, 0], at: [30, 30, 80] } as const;
  const upright = place(cube(), {
    at: [1.5, 0, 0],
    rot: [90, 0, 0],
    scale: [0.5, 1, 1],
  });
  meshes['good tilted plate'] = place([...cube(), ...upright], tilted);
  meshes['tilted plate'] = place([...cube(), ...flip(upright)], tilted);
  const outline = roundedSquare(3, 0.2, 6);
  const turned = { rot: [56, 225, 108], at: [1, 2, 30] } as const;
  const under = place(prism(outline, -4, 0), turned);
  const above = place(
    place(prism(outline, 0, 3), { scale: [-1, 1, 1] }),
    turned,
  );
  meshes['good rounded blocks'] = [...under, ...above];
  meshes['rounded blocks'] = [...under, ...flip(above)];
  // The bad one lies in the sound one, except for its tip.
  const foot: Vec3[] = [
    [0, 0, 0],
    [10, 0, 0],
    [10, 10, 0],
    [0, 10, 0],
  ];
  const slab = hull([...foot, ...foot.map(([x, y]): Vec3 => [x, y, 3])]);
  meshes['tip out of a slab'] = [
    ...slab,
    ...flip(hull([...foot, [5, 5, 3.5]])),
  ];
  // It shows only in the gap between two blocks, far from its own corners.
  const end = (x: number, at: number): Vec3[] =>
    [0, 1, 2, 3].map((i) => [x, at + (i % 2), at + (i >> 1)]);
  const strut = hull([...end(0, 0), ...end(20, 9)]);
  const blocks = [
    ...box(0, 8, 0, 10, 0, 10, 0),
    ...box(12, 20, 0, 10, 0, 10, 0),
  ];
  meshes['good strut across a gap'] = [...blocks, ...strut];
  meshes['strut across a gap'] = [...blocks, ...flip(strut)];
  meshes['tiny cube at a corner'] = [
    ...cube(),
    ...inverted([1.02, 1.02, 1.02], 0.02),
  ];
  // A hollow that meets the outside is a dent; one that lies free is refused.
  const block = wedge([20, 0, 0], [0, 20, 0]);
  const hollow = wedge([3, 1, 50], [1, 3, 50]);
  meshes['good, with a hollow at an edge'] = [...block, ...flip(hollow)];
  meshes['round a hollow'] = [
    ...block,
    ...flip(place(hollow, { at: [1, 1, 10], scale: 0.5 })),
  ];
  // One surface that goes through itself: by a speck, or so that it shows.
  meshes['good, with a speck'] = dented(10, 3, 0.08, 0.03);
  meshes['through its own floor'] = dented(10, 3, 0.25, 0.1);
  meshes['small, through its own floor'] = dented(1, 0.3, 0.1, 0.3);
  meshes['large, through its own floor'] = dented(100, 90, 0.6, 0.00662);
  // Too thin to see, and just not.
  const thin = (thick: number): Mesh => box(1, 2, 1, 2, 1, 1 + thick, 0);
  meshes['good, with a film inside out'] = [...cube(), ...flip(thin(0.005))];
  meshes['a thin plate inside out'] = [...cube(), ...flip(thin(0.02))];
  meshes['good thin plate'] = thin(0.0001);
  // Rounding gives a small tilted sheet a volume, of either sign.
  for (let i = 0; i < 12; i++) {
    const small = place(sheet(), {
      at: [1, 1, 1],
      rot: [31 * i, 47 * i, 0],
      scale: 0.1,
    });
    meshes[`good, with small sheet ${i}`] = [...cube(), ...small];
    meshes[`small sheet ${i}`] = small;
  }
  const [[a, b]] = cube();
  const tip: Vec3 = [3, 3, 3];
  const fold: Mesh = [
    [a, b, tip],
    [b, a, tip],
  ];
  meshes['good, with a fold'] = [...cube(), ...fold];
  meshes['a fold alone'] = [...place(cube(), { at: [9, 0, 0] }), ...fold];
  const parts = Object.entries(meshes).map(([name, mesh]) => ({ name, mesh }));
  expect(brokenParts(parts)).toEqual([
    'apart',
    'sharing a corner',
    'sharing an edge',
    'pairs sharing a corner',
    'pairs sharing an edge of their contacts',
    'plate turned 90',
    'plate turned 180',
    'plate turned 270',
    'wedges, nearly level',
    'wedges, nearly level, bad one first',
    'pairs a hair apart',
    'tilted plate',
    'rounded blocks',
    'tip out of a slab',
    'strut across a gap',
    'tiny cube at a corner',
    'round a hollow',
    'through its own floor',
    'small, through its own floor',
    'large, through its own floor',
    'a thin plate inside out',
    ...Array.from({ length: 12 }, (_, i) => `small sheet ${i}`),
    'a fold alone',
  ]);
});

it('names a part with a doubled face, once', () => {
  const doubled = [...cube(), cube()[0]];
  expect(
    repeatedParts([
      { name: 'doubled', mesh: doubled },
      { name: 'sound', mesh: place(cube(), { at: [9, 0, 0] }) },
      { name: 'twice', mesh: [...sheet(), ...sheet()] },
    ]),
  ).toEqual(['doubled', 'twice']);
});

it('names a part that loses geometry or has no thickness', () => {
  const lost = (mesh: Mesh): Mesh => [...cube(), ...mesh];
  const sheets = Array.from({ length: 40 }, (_, i) =>
    place(i % 2 ? cube() : sheet(), {
      scale: [1, 1, 0],
      rot: [7 * i, 3 * i, 5 * i],
      at: [0.37 * i, 0.11 * i, 0.7 * i],
    }),
  );
  const parts = [
    lost(place(cube(), { at: [NaN, 0, 0] })),
    lost(place(cube(), { at: [5, 0, 0], scale: 1e-6 })),
    place(cube(), { scale: [1e-6, 1, 1e-6] }),
    ...sheets,
  ].map((mesh, i) => ({ name: `part ${i}`, mesh }));
  expect(brokenParts(parts)).toEqual(parts.map(({ name }) => name));
});

describe('the assembled body', () => {
  it('keeps every weapon a shell the fitter can lift out', () => {
    // The chamfered boxes share the four corners of their contact face.
    const arm = { name: 'arm', mesh: box(0, 10, 0, 10, 0, 100) };
    const gun = { name: 'WEAPON-gun', mesh: box(0, 10, 10, 14, 0, 100) };
    expect(() => buildParts([arm, gun])).toThrow(
      'Weapons share a corner with another part: WEAPON-gun.',
    );
    expect(separateWeapons([arm, gun])).toEqual([]);
    const sunk = { name: 'WEAPON-gun', mesh: box(1, 9, 9, 14, 1, 99) };
    expect(separateWeapons([arm, sunk])).toEqual(['WEAPON-gun']);
    expect(JSON.parse(buildParts([arm, sunk]))).toMatchObject({
      triangles: arm.mesh.length + sunk.mesh.length,
    });
  });

  it('has no loose shell, part added twice or other height', () => {
    const body = { name: 'body', mesh: tall() };
    const loose = place(cube(), { at: [80, 0, 7] });
    expect(() => buildParts([body, { name: 'loose', mesh: loose }])).toThrow(
      'Pieces are detached from the body, around (80.0, 0.0, 7.0)',
    );
    expect(() => buildParts([body, { ...body, name: 'again' }])).toThrow(
      'Parts have a triangle the body already has: again.',
    );
    const turned = body.mesh.map(([a, b, c]): Mesh[number] => [b, c, a]);
    expect(() => buildParts([body, { name: 'turned', mesh: turned }])).toThrow(
      'Parts have a triangle the body already has: turned.',
    );
    for (const mesh of [
      cube(),
      place(tall(), { scale: 0.5 }),
      box(0, 9, 0, 9, 1, 100),
    ])
      expect(() => buildParts([{ name: 'small', mesh }])).toThrow(
        'a body stands from z 0 to z 100; "test" goes from',
      );
    expect(existsSync(join(dir, 'out.stl'))).toBe(false);
  });

  it('reports the pivot of the file, not of the unrounded mesh', () => {
    // 1.000996 is written as 1.001, which moves the middle past 0.5005.
    const mesh = box(0, 1.000996, 0, 4, 0, 100, 0.2);
    expect(JSON.parse(buildParts([{ name: 'post', mesh }])).pivot).toEqual([
      -0.501, -2,
    ]);
    // The converter makes this one 100 high, and its middle moves with it.
    const low = box(0, 20, 0, 4, 0, 99.992);
    expect(JSON.parse(buildParts([{ name: 'low', mesh: low }])).pivot).toEqual([
      -10.001, -2,
    ]);
  });
});

it('names an unknown body and a missing argument', () => {
  const out = join(dir, 'out.stl');
  for (const body of ['nobody', 'constructor'])
    expect(() => buildBody(body, out)).toThrow(`unknown body "${body}"`);
  expect(() => buildBody(undefined, out)).toThrow('missing the body name');
  expect(() => buildBody('shadowhawk', undefined)).toThrow(
    'missing the output path',
  );
});

it('refuses a body with no parts and writes nothing', () => {
  const bodies: Record<string, IBodyEntry> = { empty: { make: () => [] } };
  const out = join(dir, 'empty.stl');
  expect(() => buildBody('empty', out, [], bodies)).toThrow(
    'body "empty" has no parts',
  );
  expect(existsSync(out)).toBe(false);
});

it('checks the file as the gallery reads it, not a rounded copy', () => {
  // A seam far narrower than a hair, but the reader joins equal corners only.
  const [[a, b, c], ...rest] = cube();
  const seam: Mesh = [[[a[0] + 0.00004, a[1], a[2]], b, c], ...rest];
  // So small that all its corners are written as one.
  const dust = place(cube(), { scale: 1e-6 });
  const parts = [
    { name: 'seam', mesh: seam },
    { name: 'dust', mesh: dust },
    { name: 'good', mesh: cube() },
  ];
  expect(brokenParts(parts)).toEqual(['seam', 'dust']);
  const out = join(dir, 'seam.stl');
  expect(() =>
    buildBody('seam', out, [], { seam: { make: () => parts } }),
  ).toThrow('have a coordinate that is not a number: seam, dust.');
  expect(existsSync(out)).toBe(false);
});

it('says where a gap in a print has to be closed', () => {
  const bodies: Record<string, IBodyEntry> = {
    holed: { make: () => [{ name: 'holed', mesh: cube().slice(1) }] },
  };
  expect(() => buildBody('holed', join(dir, 'holed.stl'), [], bodies)).toThrow(
    "Parts are not closed solids facing outward, lose a shell to rounding or have a coordinate that is not a number: holed. Mend them in the chassis's build step, before the parts are returned; a downloaded print gets no exception.",
  );
});

describe('a body built from a downloaded print', () => {
  const print = encodeStl(tall());
  const make = jest.fn((mesh: Mesh) => [{ name: 'copy', mesh }]);
  const bodies: Record<string, IBodyEntry> = {
    copy: fromPrint({ original: 'cube.stl', sha256: print.sha256 }, make),
    own: { make: () => [{ name: 'own', mesh: tall() }] },
  };
  const build = (...sources: string[]): string =>
    buildBody('copy', join(dir, 'out', 'copy.stl'), sources, bodies);
  beforeEach(() => make.mockClear());

  it('is built from the file with the pinned hash, whatever its name', () => {
    writeFileSync(join(dir, 'renamed.stl'), print.bytes);
    expect(JSON.parse(build(dir))).toMatchObject({ triangles: 12 });
    expect(make).toHaveBeenCalledTimes(1);
  });

  it('is refused when the file has other bytes', () => {
    writeFileSync(
      join(dir, 'cube.stl'),
      encodeStl(place(cube(), { scale: 2 })).bytes,
    );
    expect(() => build(dir)).toThrow(
      'Missing or changed source STLs: cube.stl',
    );
    expect(make).not.toHaveBeenCalled();
  });

  it('never overwrites a print that a body is built from, under any name', () => {
    for (const name of ['cube.stl', 'renamed copy.stl'])
      writeFileSync(join(dir, name), print.bytes);
    for (const name of ['cube.stl', 'renamed copy.stl']) {
      const out = join(dir, name);
      for (const body of ['copy', 'own'])
        expect(() => buildBody(body, out, [dir], bodies)).toThrow(
          'the output would overwrite the downloaded cube.stl',
        );
      expect(readFileSync(out).equals(print.bytes)).toBe(true);
    }
    expect(make).not.toHaveBeenCalled();
    // Any other file there is an earlier output, and is replaced.
    const out = join(dir, 'old.stl');
    writeFileSync(out, 'old');
    buildBody('copy', out, [dir], bodies);
    expect(readFileSync(out).equals(print.bytes)).toBe(true);
  });

  it('is refused when the file is missing', () => {
    expect(() => build(dir)).toThrow(
      'Missing or changed source STLs: cube.stl',
    );
    expect(() => build(join(dir, 'cube.stl'))).toThrow('ENOENT');
    expect(() => build()).toThrow('missing the input path for cube.stl');
    expect(make).not.toHaveBeenCalled();
  });
});
