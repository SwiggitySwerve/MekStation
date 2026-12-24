/**
 * The Cyclops build, on a made-up print. The artist's file is downloaded by
 * hand and is not here; the build command refuses to run without it.
 */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { brokenParts, buildBody } from '../bodies/build';
import { cyclops, CYCLOPS_PRINT } from '../bodies/cyclops';
import { ARM_TOP, CALF_TOP, lensLip, shin } from '../bodies/cyclops/outline';
import { pocketed, rect } from '../bodies/cyclops/parts';
import { printShells } from '../bodies/cyclops/print';
import { circleCentre, faceAt, type IFaceHint } from '../bodies/cyclops/probe';
import { BODY_HINTS, columnAxis } from '../bodies/cyclops/survey';
import { bounds, check } from '../bodies/measure';
import { dot, unit, weldKey, type Mesh, type Vec3 } from '../bodies/mesh';
import { upright } from '../bodies/printCut';
import { box, mirrorX } from '../bodies/shapes';
import { encodeStl } from '../bodies/stlFile';
import {
  ARM,
  bareArm,
  column,
  madeUpPrint,
  plateAt,
  PORT,
  rightArm,
  sculptedGun,
  sculptedLauncher,
} from './bodyCyclops.test-support';
import { gridBox, separateWeapons, written } from './bodyShapes.test-support';

const parts = cyclops(madeUpPrint());
const part = (name: string): Mesh => {
  const found = parts.find((p) => p.name === name);
  if (!found) throw Error('no part ' + name);
  return found.mesh;
};

describe('Cyclops body', () => {
  it('is made only of closed, outward-facing shells', () => {
    expect(brokenParts(parts)).toEqual([]);
  });

  it('leaves no gap in the written file', () => {
    expect(check(written(parts.flatMap((p) => p.mesh))).open).toBe(0);
  });

  it.each(['WEAPON-LRM rack', 'WEAPON-SRM rack'])(
    'keeps all eight corners of %s at the face and back',
    (name) => {
      const shell = part(name);
      const { lo, hi } = bounds(shell);
      for (const y of [lo[1], hi[1]]) {
        const rim = shell
          .flat()
          .filter(
            ([x, depth, z]) =>
              depth === y &&
              (x === lo[0] || x === hi[0] || z === lo[2] || z === hi[2]),
          );
        expect(new Set(rim.map(weldKey)).size).toBe(8);
      }
    },
  );

  it('trims both thighs level under the hip covers', () => {
    for (const name of ['leg R', 'leg L'])
      expect(bounds(part(name)).hi[2]).toBeCloseTo(57, 4);
  });

  it('splits the hull so that a side torso leaves as a whole piece', () => {
    expect(bounds(part('hull side R')).lo[0]).toBeCloseTo(8.21, 4);
    expect(bounds(part('hull side L')).hi[0]).toBeCloseTo(-8.21, 4);
    expect(bounds(part('hull core')).size[0]).toBeCloseTo(16.4, 4);
    expect(bounds(part('hull core')).hi[2]).toBeCloseTo(81.15, 4);
    expect(bounds(part('rear deck')).hi[1]).toBeCloseTo(-3.9, 4);
    // No more overlap than this, or the two weigh as one shell at the head cut.
    expect(bounds(part('rear deck')).lo[2]).toBeCloseTo(81.1, 4);
  });

  it('presses the sculpted muzzle flush with its port on both arms', () => {
    const forward = ARM.fromArm([0, 1, 0]);
    const reach = (mesh: Mesh, side: 1 | -1): number =>
      Math.max(
        ...mesh.flat().map(([x, y, z]) => dot(forward, [side * x, y, z])),
      );
    expect(reach(rightArm(), 1)).toBeGreaterThan(0.4);
    expect(reach(part('arm R'), 1)).toBeCloseTo(PORT, 4);
    expect(reach(part('arm L'), -1)).toBeCloseTo(PORT, 4);
  });

  // The gallery fitter measures its forearm and hand cuts from the arm's
  // highest point, so anything taller on an arm moves every arm gun seat.
  it('puts nothing on an arm above the height the fitter measures from', () => {
    const onArms = parts.filter((p) =>
      /^(shoulder (yoke|hood|skirt)|upper arm|forearm|WEAPON-arm laser|laser bezel|wrist|elbow)/.test(
        p.name,
      ),
    );
    expect(onArms).toHaveLength(24);
    for (const { mesh } of onArms)
      expect(bounds(mesh).hi[2]).toBeLessThanOrEqual(ARM_TOP + 1e-9);
  });

  // Read back from the STL, where the names are gone: each gun must still be
  // one shell that shares no vertex with the rest of the body.
  it('keeps each sculpted stock weapon a shell the fitter can lift out', () => {
    expect(separateWeapons(parts)).toEqual([
      'WEAPON-AC/20 barrel',
      'WEAPON-LRM rack',
      'WEAPON-SRM rack',
      'WEAPON-arm laser L',
      'WEAPON-arm laser R',
    ]);
  });

  it('refuses a print that lacks one of the shells it builds on', () => {
    expect(() => cyclops(madeUpPrint({ head: undefined }))).toThrow(
      'Cyclops print: 0 shells look like the head',
    );
    expect(() =>
      printShells(upright(madeUpPrint({ armL: undefined }), '-y')),
    ).toThrow('the left arm');
  });

  it('refuses an arm with no sculpted muzzle, naming it', () => {
    expect(() => cyclops(madeUpPrint({ armR: bareArm() }))).toThrow(
      'no muzzle on the right arm',
    );
    expect(() => cyclops(madeUpPrint({ armL: mirrorX(bareArm()) }))).toThrow(
      'no muzzle on the left arm',
    );
  });

  it('refuses a print that lacks a face the pods follow', () => {
    expect(() => cyclops(madeUpPrint({ 'sideBrow face': undefined }))).toThrow(
      'Cyclops print: 0 faces look like the body sideBrow face',
    );
  });

  // The print decides where the pod's front is; the weapons stand on it.
  it('moves the pod, its weapons and its rack with the face found', () => {
    const { toward, near } = BODY_HINTS.sideFront;
    const moved = cyclops(
      madeUpPrint({
        'sideFront face': plateAt(
          [near[0], near[1] + 0.5, near[2]],
          [...toward],
        ),
        // The sculpted weapons are part of the pod, so they go with it.
        gun: sculptedGun(66, 0.5),
        launcher: sculptedLauncher(69.5, 0.5),
      }),
    );
    for (const name of ['RT pod', 'WEAPON-AC/20 barrel', 'WEAPON-LRM rack']) {
      const front = (body: typeof parts): number =>
        bounds(body.find((p) => p.name === name)!.mesh).hi[1];
      expect(front(moved) - front(parts)).toBeCloseTo(0.5, 4);
    }
  });

  it('rebuilds the gun and the launcher where the sculpted ones were', () => {
    const moved = cyclops(
      madeUpPrint({ gun: sculptedGun(67), launcher: sculptedLauncher(70) }),
    );
    for (const [name, rise] of [
      ['WEAPON-AC/20 barrel', 1],
      ['AC/20 port', 1],
      ['WEAPON-LRM rack', 0.5],
    ] as const) {
      const middle = (body: typeof parts): number => {
        const { lo, hi } = bounds(body.find((p) => p.name === name)!.mesh);
        return (lo[2] + hi[2]) / 2;
      };
      expect(middle(moved) - middle(parts)).toBeCloseTo(rise, 3);
    }
  });

  it('stands each socket where the joint ball was', () => {
    const lifted = cyclops(
      madeUpPrint({ hipBall: gridBox([4, -2, 49], [12, 6, 57], () => 10) }),
    );
    const height = (body: typeof parts): number => {
      const socket = body.find((p) => p.name === 'hip socket R')!.mesh;
      return (bounds(socket).lo[2] + bounds(socket).hi[2]) / 2;
    };
    expect(height(lifted) - height(parts)).toBeCloseTo(3, 3);
    expect(() => cyclops(madeUpPrint({ hipBall: undefined }))).toThrow(
      'Cyclops print: 0 shells look like the right hip ball',
    );
  });

  it('moves the leg armour with the leg it is measured from', () => {
    const moved = cyclops(madeUpPrint({ legR: column(14, 2, 0) }));
    for (const name of [
      'right leg hip cap',
      'right leg thigh plate',
      'right leg calf guard',
      'right leg knee hub in',
    ]) {
      const middle = (body: typeof parts): number => {
        const { lo, hi } = bounds(body.find((p) => p.name === name)!.mesh);
        return (lo[0] + hi[0]) / 2;
      };
      expect(middle(moved) - middle(parts)).toBeCloseTo(-0.5, 3);
    }
  });
});

describe('Cyclops measurements', () => {
  it('finds the axis of a leaning column', () => {
    const [x, y] = columnAxis(column(14, 3, 20), [14, -3, 20], 20);
    expect(x).toBeCloseTo(14, 2);
    expect(y).toBeCloseTo(3, 2);
  });

  it('fits a circle to points on part of it', () => {
    const arc = [0, 0.4, 0.9, 1.5].map((a): [number, number] => [
      7 + 3 * Math.cos(a),
      -2 + 3 * Math.sin(a),
    ]);
    const [x, y] = circleCentre(arc);
    expect(x).toBeCloseTo(7, 9);
    expect(y).toBeCloseTo(-2, 9);
    expect(() =>
      circleCentre([
        [0, 0],
        [1, 1],
        [2, 2],
      ]),
    ).toThrow('no circle');
  });

  it('measures the whole of a face, not only what lies beside the hint', () => {
    // Squares of one unit: only those at the left end lie beside the hint.
    const slab = gridBox([-4, 9, -4], [8, 10, 4], () => 12);
    const face = faceAt(slab, 'x', { toward: [0, 1, 0], near: [-3, 10, 0] });
    expect([face.lo[0], face.hi[0], face.mid[0]]).toEqual([-4, 8, 2]);
  });
});

describe('Cyclops print faces', () => {
  const hint: IFaceHint = { toward: [0, 1, 0], near: [0, 10, 0] };

  it('takes the plane of the face beside the hint', () => {
    const toward: Vec3 = [0.02, 1, 0.05];
    const on: Vec3 = [0.6, 10.4, -0.5];
    const [normal, offset] = faceAt(plateAt(on, toward), 'x', hint).plane;
    unit(toward).forEach((v, j) => expect(normal[j]).toBeCloseTo(v, 9));
    expect(offset).toBeCloseTo(dot(unit(toward), on), 9);
  });

  it('passes over a chip beside the face', () => {
    const [, offset] = faceAt(
      [
        ...plateAt([0, 10, 0], [0, 1, 0]),
        ...plateAt([0, 10.6, 0], [0, 1, 0], 2),
      ],
      'x',
      hint,
    ).plane;
    expect(offset).toBeCloseTo(10, 9);
  });

  it.each<[string, Mesh, number]>([
    ['nothing there', plateAt([9, 10, 0], [0, 1, 0]), 0],
    ['a face turned 8 degrees away', plateAt([0, 10, 0], [0.14, 1, 0]), 0],
    ['a face 1.5 behind the point', plateAt([0, 8.5, 0], [0, 1, 0]), 0],
    ['only a chip', plateAt([0, 10, 0], [0, 1, 0], 3), 0],
    [
      'two faces there',
      [...plateAt([0, 10, 0], [0, 1, 0]), ...plateAt([0, 10.6, 0], [0, 1, 0])],
      2,
    ],
  ])('stops on %s', (_, mesh, found) => {
    expect(() => faceAt(mesh, 'brow', hint)).toThrow(
      `Cyclops print: ${found} faces look like the brow`,
    );
  });
});

describe('Cyclops shapes', () => {
  it('sinks a pocket without opening the shell', () => {
    const solid = box(-3, 3, -1, 1, -3, 3, 0.4);
    const sunk = pocketed(solid, 1, rect(-1, 1, -1, 1), 0);
    expect(check(sunk).open).toBe(0);
    expect(check(solid).volume - check(sunk).volume).toBeCloseTo(4, 4);
  });

  it('refuses a pocket in a face whose rim is not one loop', () => {
    const two = [box(-3, -1, -1, 1, -1, 1, 0), box(1, 3, -1, 1, -1, 1, 0)];
    expect(() => pocketed(two.flat(), 1, rect(-2, 2, -0.5, 0.5), 0)).toThrow(
      'pocketed: the front face at y 1 has no one rim',
    );
  });

  it('keeps both calf tops level and at one height on a leaning shin', () => {
    for (const lean of [0, 22]) {
      const calf = shin({ side: 1, x: 14, y: 0, lean, kneeShift: 0 })[0][1];
      expect(bounds(calf).hi[2]).toBeCloseTo(CALF_TOP, 6);
      // The whole eight-cornered top ring lies at that height.
      const top = calf.flat().filter((p) => p[2] > CALF_TOP - 1e-6);
      expect(new Set(top.map(weldKey)).size).toBe(8);
    }
  });

  it('makes the lens lip of closed blocks with a middle corner each', () => {
    const lip = lensLip([0, 0], {
      inner: 3,
      step: 4,
      outer: 5,
      y0: 0,
      low: 2,
      y1: 3,
    });
    expect(lip).toHaveLength(12);
    expect(brokenParts(lip.map(([name, mesh]) => ({ name, mesh })))).toEqual(
      [],
    );
    const rim = new Set(
      lip
        .flatMap(([, mesh]) => mesh.flat())
        .filter((p) => p[1] === 3 && Math.hypot(p[0], p[2]) < 3.001)
        .map((p) => Math.round((Math.atan2(p[2], p[0]) * 180) / Math.PI)),
    );
    // Two block ends at each of 12 joints and a middle corner in each block.
    expect(rim.size).toBe(36);
  });
});

describe('Cyclops build command', () => {
  let dir = '';
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'cyclops-'));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));
  const out = (): string => join(dir, 'out.stl');

  it('stops, and says which file it wants, without the print', () => {
    expect(() => buildBody('cyclops', out())).toThrow(
      `missing the input path for ${CYCLOPS_PRINT.original}`,
    );
    expect(() => buildBody('cyclops', out(), [dir])).toThrow(
      `Missing or changed source STLs: ${CYCLOPS_PRINT.original}`,
    );
  });

  it('stops when the file of that name has other bytes', () => {
    const { bytes } = encodeStl(madeUpPrint());
    writeFileSync(join(dir, CYCLOPS_PRINT.original), bytes);
    expect(() => buildBody('cyclops', out(), [dir])).toThrow(
      'Missing or changed source STLs',
    );
  });
});
