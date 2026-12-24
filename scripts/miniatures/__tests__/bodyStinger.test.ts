/**
 * The Stinger build, on a made-up print: plain blocks and tubes at places of
 * their own, chosen only to obey the rules that tell the shells apart. The
 * artist's file is downloaded by hand and is not here; the build command
 * refuses to run without it.
 */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { brokenParts, buildBody } from '../bodies/build';
import { SIDE_CUT_SHARE } from '../bodies/galleryCuts';
import { bounds, check, shells } from '../bodies/measure';
import {
  dot,
  flip,
  lerp,
  mapVertices,
  mul,
  sub,
  unit,
  weldKey,
  type Mesh,
  type Point2,
  type Vec3,
} from '../bodies/mesh';
import { facePart, mirrorX } from '../bodies/shapes';
import { hull, lathe, place } from '../bodies/solids';
import { stinger, STINGER_PRINT } from '../bodies/stinger';
import { backSlope, onFront, roundFaces } from '../bodies/stinger/faces';
import {
  CORE_HALF,
  EYE_FLOOR,
  EYE_TOP,
  FLANK_IN,
  HEAD_BOX,
  HEAD_CUT,
  HIP_CUT,
} from '../bodies/stinger/layout';
import {
  addStruts,
  inward,
  tie,
  towardAxis,
  weld,
} from '../bodies/stinger/links';
import { blindTube, octagon } from '../bodies/stinger/parts';
import { encodeStl } from '../bodies/stlFile';
import {
  asDownload,
  gridBox,
  separateWeapons,
  written,
} from './bodyShapes.test-support';

/** A box with corners all over it: struts run from corner to corner. */
const block = (lo: Vec3, hi: Vec3): Mesh =>
  gridBox(lo, hi, (length) => Math.ceil(length / 2));

type IRing = readonly [r: number, depth: number];

/** Sink a round hole of eight corners into the flat back or front of a block,
 * in place of the four squares round `at`. Its profile runs inward: radius and
 * depth. The last ring is closed by a floor. */
function sink(mesh: Mesh, at: Vec3, profile: readonly IRing[]): Mesh {
  const [cx, face, cz] = at;
  // The outline of the four squares, clockwise as seen from the front.
  const square: Vec3[] = [
    [2, 0],
    [2, -2],
    [0, -2],
    [-2, -2],
    [-2, 0],
    [-2, 2],
    [0, 2],
    [2, 2],
  ].map(([x, z]) => [cx + x, face, cz + z]);
  const out = Math.sign(face);
  const loops = [
    square,
    ...profile.map(([r, depth]) =>
      square.map((_, k): Vec3 => {
        const a = (-k * Math.PI) / 4;
        return [cx + r * Math.cos(a), face - out * depth, cz + r * Math.sin(a)];
      }),
    ),
  ];
  const [floor] = loops.slice(-1);
  const hole = square.flatMap((_, k): Mesh => {
    const j = (k + 1) % 8;
    return [
      ...loops.slice(1).flatMap(
        (ring, i): Mesh => [
          [ring[k], loops[i][k], loops[i][j]],
          [ring[k], loops[i][j], ring[j]],
        ],
      ),
      [[cx, floor[0][1], cz], floor[k], floor[j]],
    ];
  });
  const rest = mesh.filter(
    (t) =>
      !t.every(
        ([x, y, z]) =>
          y === face && Math.abs(x - cx) <= 2 && Math.abs(z - cz) <= 2,
      ),
  );
  return [...rest, ...(out > 0 ? hole : flip(hole))];
}

/** A tube with corners all along it. `slant` pulls one side of its end back,
 * `taper` draws it in toward the end. */
function tube(
  end: Vec3,
  toward: Vec3,
  { r = 1.6, length = 20, slant = 0, taper = 0 } = {},
): Mesh {
  const axis = unit(toward);
  const steps = Array.from({ length: 15 }, (_, i) => (length * i) / 14);
  const profile = steps.map((y): Point2 => [r - (taper * y) / length, y]);
  const start = sub(end, mul(axis, length));
  const straight = lathe([[0, 0], ...profile, [0, length]], 8);
  const cut = mapVertices(straight, ([x, y, z]) => [
    x,
    y === length ? y - slant * (x + r) : y,
    z,
  ]);
  return facePart(start, axis, cut);
}

/** Its lower back is sunk in, by `depth` at each height, and carries two bumps
 * for nozzles. */
const lowBack = (mesh: Mesh, depth: (z: number) => number): Mesh =>
  mapVertices(mesh, ([x, y, z]) => {
    const sunk = y === -14 && Math.abs(x) < 14 && z > 56 && z < 68;
    const bump = Math.abs(x) === 4 && z === 62 ? 1.4 : 0;
    return [x, sunk ? y + depth(z) - bump : y, z];
  });

/** The chest, with two round pockets on either side of its nose: a bevel and a
 * floor each. `low` is the middle of the lower one on the right. */
const POCKET: IRing[] = [
  [1.3, 1.8],
  [1, 2],
];
const chest = (
  sides: readonly number[] = [1, -1],
  [x, low]: Point2 = [6, 62],
  pocket = POCKET,
  depth = (_z: number): number => 3,
): Mesh =>
  sides
    .flatMap((s) => [low, low + 6].map((z): Vec3 => [x * s, 20, z]))
    .reduce(
      (mesh, at) => sink(mesh, at, pocket),
      lowBack(block([-16, -14, 56], [16, 20, 86]), depth),
    );

/** A leaning shin, its back looking down, with the two nozzles in it. */
const shin = (nozzles: readonly number[] = [-2, -8]): Mesh =>
  place(
    nozzles.reduce(
      (mesh, z) =>
        sink(
          mesh,
          [0, -6, z],
          [
            [1.8, 1],
            [0.9, 1],
            [0.7, 2],
          ],
        ),
      block([-6, -6, -12], [6, 6, 12]),
    ),
    { rot: [20, 0, 0], at: [14, -2, 25] },
  );

/** The three calf jets of one bank. */
const calfJets = (bank: string, x: number, lean: number): [string, Mesh][] =>
  ['upper', 'middle', 'lower'].map((name, i) => [
    `${name} ${bank} calf jet`,
    tube([x, -20, 24 - 4 * i], [lean, -1, -0.2], { r: 1, length: 14 }),
  ]);

/** Shells of the right side; the left ones mirror them. */
const LIMBS: Record<string, Mesh> = Object.fromEntries([
  ...['upper', 'middle', 'lower'].map((name, i): [string, Mesh] => [
    name + ' head fin',
    block([4.3, -6.5, 91 - 4 * i], [6.3, 1.5, 94 - 4 * i]),
  ]),
  ['pauldron', block([20, -8, 68], [30, 8, 84])],
  ['shoulder', block([19, -9, 64], [31, 6, 78])],
  ['jetInner', tube([22, -24, 77], [0, -1, 0.1], { r: 2 })],
  ['jetOuter', tube([29, -24, 77], [0, -1, 0.1], { r: 2 })],
  ['jetLower', tube([25, -23, 65], [0, -1, -0.2], { r: 2 })],
  ['forearm', block([23, -10, 45], [35.5, 12, 60])],
  ['tubeUpper', tube([35.8, -12, 68], [0, -0.8, 0.6], { slant: 0.6 })],
  ['tubeLower', tube([35.8, -15, 61], [0, -0.8, 0.6], { slant: 0.6 })],
  ['thigh', block([10, -11, 33], [18, 6, 54])],
  ['shin', shin()],
  ...calfJets('outer', 22, 0.1),
  ...calfJets('inner', 7, -0.1),
  ['foot', gridBox([8, -30, 0], [20, 30, 9], () => 3)],
]);

const bothSides = (limbs: Record<string, Mesh>): Record<string, Mesh> =>
  Object.fromEntries(
    Object.entries(limbs).flatMap(([name, mesh]) => [
      ['right ' + name, mesh],
      ['left ' + name, mirrorX(mesh)],
    ]),
  );

const SHELLS: Record<string, Mesh> = {
  torso: chest(),
  pelvis: block([-8, -9, 42], [8, 11, 56]),
  aerial: hull([
    [-1, -18, 88],
    [1, -18, 88],
    [0, -15, 88],
    [0, -21, 100],
  ]),
  'nose gun': block([-2, 22, 58], [2, 28, 63]),
  ...bothSides(LIMBS),
};

const print = (changed: Record<string, Mesh> = {}): Mesh =>
  asDownload(Object.values({ ...SHELLS, ...changed }).flat(), '+x');

const parts = stinger(print());
const mesh = parts.flatMap((p) => p.mesh);
const part = (name: string): Mesh => {
  const found = parts.find((p) => p.name === name);
  if (!found) throw Error('no part ' + name);
  return found.mesh;
};
const middle = (name: string): Vec3 => {
  const { lo, hi } = bounds(part(name));
  return lerp(lo, hi, 0.5);
};
describe('Stinger body', () => {
  it('is made only of closed, outward-facing shells', () => {
    expect(brokenParts(parts)).toEqual([]);
    expect(check(written(mesh)).open).toBe(0);
  });

  // The gallery takes a lost limb away shell by shell, each by its middle. A
  // piece that is not joined to its limb may stay behind in the air, so every
  // strut must share a corner with both shells it holds.
  it.each(['right', 'left'])('joins the pieces of each %s limb', (side) => {
    const corners = (m: Mesh): Set<string> => new Set(m.flat().map(weldKey));
    for (const [struts, ...held] of [
      ['shoulder-tie', 'pauldron', 'shoulder'],
      ...['jetInner', 'jetOuter', 'jetLower'].flatMap((jet) => [
        [`${jet}-weld`, jet, 'shoulder'],
        [`${jet}-lip-weld`, jet, `${jet}-lip`],
      ]),
      ...['tubeUpper', 'tubeLower'].flatMap((tube) => [
        [`${tube}-weld`, tube, 'forearm'],
        [`${tube}-end-weld`, tube, `${tube}-end`],
      ]),
      ['knee-tie', 'thigh', 'shin'],
      ['thigh-panel-weld', 'thigh', 'thigh-panel'],
    ])
      for (const strut of shells(part(`${struts}-${side}`)))
        for (const name of held) {
          const own = corners(part(`${name}-${side}`));
          const shared = [...corners(strut.mesh)].some((key) => own.has(key));
          expect({ struts, name, shared }).toEqual({
            struts,
            name,
            shared: true,
          });
        }
  });

  it('keeps the head above and inside the cut that takes it off', () => {
    for (const { name, mesh: own } of parts)
      if (/^(head|aerial)-/.test(name)) {
        const { lo, hi } = bounds(own);
        expect(lo[2]).toBeGreaterThan(HEAD_CUT);
        expect(lo[0]).toBeGreaterThan(-HEAD_BOX);
        expect(hi[0]).toBeLessThan(HEAD_BOX);
      }
    // The post alone stands through it: its stub is the bearing that is left.
    for (const name of ['hull-core', 'neck-collar', 'neck-floor'])
      expect(bounds(part(name)).hi[2]).toBeLessThan(HEAD_CUT);
    const [post, neck] = ['neck-post', 'head-neck'].map((n) => bounds(part(n)));
    expect(post.hi[2]).toBeGreaterThan(neck.lo[2]);
    for (const axis of [0, 1]) {
      expect(post.lo[axis]).toBeGreaterThan(neck.lo[axis]);
      expect(post.hi[axis]).toBeLessThan(neck.hi[axis]);
    }
  });

  it('leaves the whole height of the eye paint to the glass', () => {
    const jaw = bounds(part('head-jaw')).hi[2];
    const rim = bounds(part('head-crown')).lo[2];
    const glass = bounds(part('head-glass'));
    expect(EYE_FLOOR - jaw).toBeCloseTo(0.05, 6);
    expect(rim - EYE_TOP).toBeCloseTo(0.05, 6);
    expect(glass.lo[2]).toBeLessThan(jaw);
    expect(glass.hi[2]).toBeGreaterThan(rim);
  });

  it('splits the hull so that a lost side torso leaves whole', () => {
    const cut = SIDE_CUT_SHARE * bounds(mesh).size[0];
    expect(bounds(part('hull-core')).hi[0]).toBeCloseTo(CORE_HALF, 4);
    expect(bounds(part('hull-side-right')).lo[0]).toBeCloseTo(FLANK_IN, 4);
    expect(bounds(part('hull-side-left')).hi[0]).toBeCloseTo(-FLANK_IN, 4);
    // Only the ribs that make the bulkhead cross the cut.
    const across = parts.filter(({ mesh: own }) =>
      own.some((t) => {
        const xs = t.map((p) => p[0]);
        return Math.min(...xs) < cut && Math.max(...xs) > cut;
      }),
    );
    expect(
      across
        .map(({ name }) => name)
        .filter((name) => /^(hull|torso|jump|chest|sensor)-/.test(name)),
    ).toEqual([]);
  });

  it('refuses a body so wide that the side torso cut misses the split', () => {
    const tubeUpper = tube([38, -12, 68], [0.15, -0.8, 0.6]);
    expect(() => stinger(print(bothSides({ tubeUpper })))).toThrow(
      /the side torso cut at 12\.\d+ misses the split from 11.75 to 12.45/,
    );
  });

  it('keeps the middles of the knee guards and drums below the hip cut', () => {
    for (const name of ['knee-guard-right', 'knee-drum-right']) {
      // The gallery takes the mean of a shell's corners, triangle by triangle.
      const heights = part(name)
        .flat()
        .map((p) => p[2]);
      const mean = heights.reduce((sum, z) => sum + z) / heights.length;
      expect(mean).toBeLessThan(HIP_CUT);
    }
  });

  it('closes the pockets beside the nose', () => {
    // Nothing is left between the front of the chest and its back.
    const inside = part('hull-core')
      .flat()
      .filter(([, y]) => y > -10.9 && y < 19.9);
    const sunk = inside.filter(([x, , z]) => Math.abs(x) < 11 && z < 75);
    expect(sunk.filter(([, , z]) => z > 56.1)).toEqual([]);
  });

  it('keeps each sculpted stock weapon a separate part the fitter can lift out', () => {
    expect(separateWeapons(parts)).toEqual([
      'WEAPON-machine-gun-left',
      'WEAPON-machine-gun-right',
      'WEAPON-medium-laser',
    ]);
  });

  it('centres every stock gun in a port, its base hidden in the housing', () => {
    for (const [gun, port, housing] of [
      ['WEAPON-medium-laser', 'port-right-upper', 'gun-housing-right'],
      ['WEAPON-machine-gun-right', 'port-right-lower', 'gun-housing-right'],
      ['WEAPON-machine-gun-left', 'port-left', 'gun-housing-left'],
    ]) {
      expect(middle(gun)[0]).toBeCloseTo(middle(port)[0], 4);
      expect(middle(gun)[2]).toBeCloseTo(middle(port)[2], 4);
      const front = bounds(part(housing)).hi[1];
      expect(bounds(part(gun)).lo[1]).toBeLessThan(front);
      // The floor of the empty port stands proud of the housing.
      const floor = Math.min(
        ...part(port)
          .flat()
          .map((p) => p[1])
          .filter((y) => y > bounds(part(port)).lo[1] + 0.1),
      );
      expect(floor).toBeGreaterThan(front + 0.1);
    }
  });

  // The source row darkens these faces with boxes a tenth or more from them. A
  // part that moves needs its box moved too.
  it.each([
    ['port-right-upper', 'hi', 8.65],
    ['port-right-lower', 'hi', 8.65],
    ['gun-housing-right', 'hi', 7.5],
    ['torso-port-right', 'hi', 5.2],
    ['chin-port', 'hi', 25.8],
    ['head-neck', 'hi', -0.6],
    ['jump-cell-right', 'lo', -16.4],
  ] as const)('keeps the face of %s where its paint is', (name, end, y) => {
    expect(bounds(part(name))[end][1]).toBeCloseTo(y, 4);
  });

  // Parts of our own that go with a shell of the artist's are measured on it.
  describe('on a print with its shells elsewhere', () => {
    const by = (name: string, at: Vec3): Mesh => place(LIMBS[name], { at });
    const moved = stinger(
      print({
        'nose gun': place(SHELLS['nose gun'], { at: [0, 0, 1.5] }),
        pelvis: block([-7, -9, 42], [7, 12, 56]),
        // Pockets farther out, lower and less deep, in a longer nose.
        torso: mapVertices(
          chest(
            [1, -1],
            [8, 60],
            [
              [1.3, 1.3],
              [1, 1.5],
            ],
          ),
          ([x, y, z]) => [x, y > 0 ? y + 0.9 : y, z],
        ),
        ...bothSides({
          pauldron: by('pauldron', [0.9, 0, 0]),
          jetLower: by('jetLower', [0.5, 1, 0.5]),
          tubeUpper: by('tubeUpper', [0.2, 1, 0.5]),
          shin: by('shin', [0.5, 1, 0.3]),
        }),
      }),
    );

    it.each<[string, Vec3]>([
      ['chin-port', [0, 0, 1.5]],
      ['hip-floor-right', [-1, 0, 0]],
      // Its back stays, buried in the pelvis.
      ['pelvis-plate', [0, 0.5, 0]],
      ['sensor-recess-right', [2, 1.4, -2]],
      ['chest-hatch', [0, 0.9, 0]],
      ['shoulder-plate-right', [0.9, 0, 0]],
      ['shoulder-hub-right', [0.9, 0, 0]],
      ['jetLower-lip-right', [0.5, 1, 0.5]],
      ['tubeUpper-end-right', [0.2, 1, 0.5]],
      ['knee-guard-right', [0.5, 0, 0]],
      ['knee-drum-left', [-0.5, 0, 0]],
      ['calf-nozzle-lower-right', [0.5, 1, 0.3]],
    ])('moves the %s along', (name, shift) => {
      const { lo, hi } = bounds(moved.find((p) => p.name === name)!.mesh);
      const [from, to] = [middle(name), lerp(lo, hi, 0.5)];
      shift.forEach((v, axis) =>
        expect(to[axis] - from[axis]).toBeCloseTo(v, 3),
      );
    });
  });

  describe('on a print with slopes of its own', () => {
    const sloped = stinger(
      print({
        // The front falls away to both sides, round the pockets too, and the
        // low back slopes in.
        torso: mapVertices(
          chest(undefined, undefined, undefined, (z) => 3 - 0.5 * (z - 64)),
          ([x, y, z]) => [x, y === 20 ? y + 0.3 * (16 - Math.abs(x)) : y, z],
        ),
        ...bothSides({
          shoulder: mapVertices(LIMBS.shoulder, ([x, y, z]) => [
            x,
            y === -9 ? y + 0.5 * (z - 78) : y,
            z,
          ]),
        }),
      }),
    );
    const own = (name: string): Mesh =>
      sloped.find((p) => p.name === name)!.mesh;
    /** Corners of the face that looks this way, or fewer if none does. */
    const facing = (mesh: Mesh, out: Vec3): number => {
      const far = Math.max(...mesh.flat().map((p) => dot(p, out)));
      const level = mesh.flat().filter((p) => dot(p, out) > far - 1e-3);
      return new Set(level.map(weldKey)).size;
    };

    it('faces the sensors along the chest, and level', () => {
      for (const [side, s] of [
        ['right', 1],
        ['left', -1],
      ] as const) {
        const out = unit([0.3 * s, 1, 0]);
        expect(facing(own('sensor-recess-' + side), out)).toBe(4);
      }
    });

    it('sets the hub square on the back of the shoulder', () => {
      const out = unit([0, -1, 0.5]);
      // Its eight corners and its middle.
      expect(facing(own('shoulder-hub-right'), out)).toBe(9);
      expect(facing(own('shoulder-hub-left'), out)).toBe(9);
    });

    it('slices off what stands on the slope under the back', () => {
      const out = unit([0, -1, -0.5]);
      const spine = dot([0, -11, 64], out);
      const low = own('hull-core')
        .flat()
        .map((p) => dot(p, out) - spine);
      expect(Math.max(...low)).toBeCloseTo(0.1, 3);
    });
  });

  it("puts what replaces a shell of the artist's where that was", () => {
    expect(middle('chin-port')[0]).toBeCloseTo(0, 4);
    expect(middle('chin-port')[2]).toBeCloseTo(60.5, 3);
    // The mast is cut level at the height of the artist's tip.
    const mast = part('aerial-mast').flat();
    const top = Math.max(...mast.map((p) => p[2]));
    expect(top).toBeCloseTo(100, 4);
    for (const [, y] of mast.filter((p) => p[2] > 99))
      expect(Math.abs(y + 21)).toBeLessThan(0.5);
    // The end of a tube faces the way the tube runs, its axis in the middle.
    const lip = part('jetLower-lip-right').flat();
    const axis = unit([0, -1, -0.2]);
    const rear = Math.max(...lip.map((p) => dot(p, axis)));
    const rim = lip.filter((p) => dot(p, axis) > rear - 1e-3);
    expect(rear).toBeCloseTo(dot([25, -23, 65], axis), 3);
    const { lo, hi } = bounds([rim as unknown as Mesh[number]]);
    [25, -23, 65].forEach((v, i) =>
      expect((lo[i] + hi[i]) / 2).toBeCloseTo(v, 3),
    );
  });

  it('sets each calf nozzle square on its own ring', () => {
    const rings = roundFaces(LIMBS.shin, [0, -1, -0.5]).filter((f) => f.r > 1);
    for (const [i, end] of ['upper', 'lower'].entries()) {
      const { at, normal } = rings[i];
      const off = sub(middle(`calf-nozzle-${end}-right`), at);
      const along = dot(off, normal);
      expect(Math.hypot(...sub(off, mul(normal, along)))).toBeLessThan(1e-3);
      expect(Math.abs(along)).toBeLessThan(1);
    }
  });

  it('ends all calf jets in one upright plane, for one paint box', () => {
    const jets = parts.filter(({ name }) => name.startsWith('calf-jet'));
    expect(jets).toHaveLength(12);
    for (const jet of jets) {
      const rear = bounds(jet.mesh).lo[1];
      expect(rear).toBeCloseTo(-22.9, 4);
      const end = new Set(
        jet.mesh
          .flat()
          .filter((p) => p[1] < rear + 1e-6)
          .map(String),
      );
      expect(end.size).toBe(6);
    }
  });

  it('drops what it replaces and keeps every other shell of the print', () => {
    const kept = parts.filter(({ name }) => /^(print\d|pelvis$)/.test(name));
    const tops = kept.map(({ mesh: own }) => bounds(own).hi[2].toFixed(1));
    expect(tops.sort()).toEqual(['56.0', '9.0', '9.0']);
  });

  const FINS = ['upper', 'middle', 'lower'].map((n) => `right ${n} head fin`);
  const NAMES: Record<string, string> = {
    'right middle head fin': FINS.join(', '),
    'right tubeLower': 'right tubeUpper, right tubeLower',
    'right jetOuter': 'right jetInner, right jetOuter',
    'right middle inner calf jet':
      'right upper calf jet, right middle calf jet, right lower calf jet',
    'left lower outer calf jet': 'left lower calf jet',
  };
  const SOUGHT = [
    'torso',
    'aerial',
    'pelvis',
    'nose gun',
    'right pauldron',
    'right shoulder',
    'right jetLower',
    'right forearm',
    'right thigh',
    'right shin',
    'left shin',
    'left upper head fin',
    ...Object.keys(NAMES),
  ];

  it.each(SOUGHT)('refuses a print without its %s', (missing) => {
    const row = (NAMES[missing] ?? missing).split(', ');
    expect(() => stinger(print({ [missing]: [] }))).toThrow(
      `Stinger print: ${row.length - 1} shells look like the ${row.join(', ')}`,
    );
  });

  it.each(SOUGHT)('refuses to choose between two for the %s', (name) => {
    const row = (NAMES[name] ?? name).split(', ');
    // Corners at other places, or the two would be one shell.
    const second = place(SHELLS[name], { at: [0.03, 0.07, -0.05] });
    expect(() => stinger(print({ second }))).toThrow(
      `Stinger print: ${row.length + 1} shells look like the ${row.join(', ')}`,
    );
  });

  it('refuses a left shell that does not mirror the right one', () => {
    const moved = place(SHELLS['left thigh'], { at: [0, 0.7, 0] });
    expect(() => stinger(print({ 'left thigh': moved }))).toThrow(
      'Stinger print: 0 shells look like the left thigh',
    );
  });

  it.each([
    ['right', -1],
    ['left', 1],
  ])('refuses a chest without its %s pocket', (name, other) => {
    expect(() => stinger(print({ torso: chest([other]) }))).toThrow(
      `Stinger print: 0 floors look like the ${name} chest pocket`,
    );
  });

  // Each of them narrows toward its end.
  it.each<[string, Record<string, Mesh>]>([
    [
      'jetInner-right',
      { jetInner: tube([22, -24, 77], [0, -1, 0.1], { r: 2, taper: 1 }) },
    ],
    [
      'tubeLower-right',
      { tubeLower: tube([35.8, -15, 61], [0, -0.8, 0.6], { taper: 1 }) },
    ],
    [
      'calf-jet1-outer',
      {
        'middle outer calf jet': tube([22, -20, 20], [0.1, -1, -0.2], {
          r: 1,
          length: 14,
          taper: 0.5,
        }),
      },
    ],
  ])('refuses a print whose %s has no axis to measure', (name, changed) => {
    expect(() => stinger(print(bothSides(changed)))).toThrow(
      `the ${name} has no straight end to measure an axis on`,
    );
  });

  it('refuses a shin without both of its nozzles', () => {
    expect(() => stinger(print(bothSides({ shin: shin([-2]) })))).toThrow(
      'Stinger print: 1 rings look like the calf nozzles',
    );
  });
});

describe('faces of the print', () => {
  it('finds round floors and rings that look one way, from the top', () => {
    const floors = roundFaces(chest([1]), [0, 1, 0]);
    expect(floors.map(({ at }) => at.map(Math.round))).toEqual([
      [6, 18, 68],
      [6, 18, 62],
    ]);
    for (const { r, normal } of floors) {
      expect(r).toBeCloseTo(1, 6);
      expect(normal[1]).toBeCloseTo(1, 6);
    }
    // The rings of the nozzles, and the small floors in them.
    const rings = roundFaces(shin(), [0, -1, -0.5]);
    expect(rings.map(({ r }) => r.toFixed(1)).sort()).toEqual([
      '0.7',
      '0.7',
      '1.8',
      '1.8',
    ]);
    expect(roundFaces(shin(), [0, 1, 0])).toEqual([]);
  });

  it('finds the foremost point of a shell at a place in front', () => {
    const wedge = hull([
      [-1, 0, 0],
      [1, 0, 0],
      [-1, 0, 4],
      [1, 0, 4],
      [-1, 2, 0],
      [1, 2, 0],
    ]);
    // Also where two faces meet, and at the very edge.
    for (const [x, z, y] of [
      [0.3, 1, 1.5],
      [0, 2, 1],
      [1, 0, 2],
    ])
      expect(onFront(wedge, x, z)).toEqual([x, expect.closeTo(y, 6), z]);
    expect(() => onFront(wedge, 0, 5)).toThrow('no surface at x 0, z 5');
  });
});

describe('the slope on the back of a shell', () => {
  it('is that of its rearmost surface between two heights, facing out', () => {
    // Its back leans in by a half on the way up, its front stands upright.
    const wall = hull(
      [-1, 1].flatMap((x): Vec3[] => [
        [x, 0, 0],
        [x, 2, 4],
        [x, 5, 0],
        [x, 5, 4],
      ]),
    );
    const [at, out] = backSlope(wall, 0.3, [1, 3]);
    expect(at).toEqual([0.3, expect.closeTo(0.5, 6), 1]);
    unit([0, -2, 1]).forEach((v, i) => expect(out[i]).toBeCloseTo(v, 6));
    expect(() => backSlope(wall, 0.3, [1, 5])).toThrow('no surface');
  });
});

describe('Stinger links', () => {
  const [a, b] = [0, 6].map((x) =>
    gridBox([x - 2, -2, -2], [x + 2, 2, 2], () => 3),
  );

  it('ties two shells into one by the shortest way', () => {
    const strut = tie(a, b);
    expect(shells([...a, ...b, ...strut])).toHaveLength(1);
    expect(check(strut).open).toBe(0);
    expect(bounds(strut).size[0]).toBeCloseTo(2, 6);
  });

  it('welds two shells that cross with separate struts', () => {
    const over = place(a, { at: [2.1, 0.3, 0.2] });
    const strut = weld(a, over, {
      count: 3,
      reach: 5,
      apart: 0.5,
      thicken: inward,
    });
    expect(shells([...a, ...over, ...strut])).toHaveLength(1);
    expect(check(strut).open).toBe(0);
    expect(shells(strut)).toHaveLength(3);
  });

  it('adds struts only when each of them holds both shells', () => {
    const added: string[] = [];
    const keep = (name: string): void => void added.push(name);
    const strut = tie(a, b);
    addStruts(keep, 'held', strut, a, b);
    // One good strut does not make up for one that touches neither shell, or
    // only the first. That one starts at another corner: two struts that share
    // one are a single shell.
    for (const loose of [
      place(strut, { at: [0, 0.01, 0] }),
      tie(a, place(b, { at: [0, 3, 0] })),
    ])
      expect(() => addStruts(keep, 'half', [...strut, ...loose], a, b)).toThrow(
        'Stinger: 1 struts of half miss a shell',
      );
    expect(added).toEqual(['held']);
  });

  it('refuses to weld shells that stand apart', () => {
    expect(() =>
      weld(a, b, { count: 1, reach: 9, apart: 1, thicken: inward }),
    ).toThrow('Shells to weld do not overlap');
  });

  it('bends a strut in a tube toward its axis', () => {
    const bent = towardAxis([0, 0, 0], [0, 1, 0])([4, 5, 0]);
    for (const [x, y] of bent) {
      expect(Math.abs(x)).toBeLessThan(2.5);
      expect(y).toBeCloseTo(5, 6);
    }
  });
});

describe('Stinger shapes', () => {
  it('sinks a square bore that stops short of the back', () => {
    for (const turn of [0, 0.5]) {
      const socket = blindTube(octagon(2, turn), 1, 4, 1.5);
      expect(brokenParts([{ name: 'socket', mesh: socket }])).toEqual([]);
      const face = 4 * 2 * 2 * Math.SQRT1_2;
      expect(check(socket).volume).toBeCloseTo(face * 4 - 4 * 1.5, 4);
      const floor = socket.flat().filter((p) => p[1] === 2.5);
      for (const [x, , z] of floor)
        expect(Math.max(Math.abs(x), Math.abs(z))).toBeCloseTo(1, 6);
    }
  });
});

describe('Stinger build command', () => {
  let dir = '';
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'stinger-'));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));
  const out = (): string => join(dir, 'out.stl');

  it('stops, and says which file it wants, without the print', () => {
    expect(() => buildBody('stinger', out())).toThrow(
      `missing the input path for ${STINGER_PRINT.original}`,
    );
  });

  it('refuses another file under the name of the print', () => {
    const path = join(dir, STINGER_PRINT.original);
    writeFileSync(path, encodeStl(print()).bytes);
    expect(() => buildBody('stinger', out(), [path])).toThrow(
      STINGER_PRINT.original,
    );
  });
});
