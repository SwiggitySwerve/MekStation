import type { AddPart, Mesh, Vec3 } from '../mesh';

import { at, fist, plates, tile, X, Y, Z } from '../sculpt';
import { box, extrude, facePart, ring, type Side, xdrum, yaw } from '../shapes';
import { drum } from '../solids';
import { bolt, limb, octagon, on, panel, rim, shell, tunnel } from './forms';

/** Rounded shoulder cap of ribbed bands, an open hub on its outer end and the
 * short upper arm below. */
function shoulder(part: AddPart, s: Side, elbow: Vec3): void {
  const [cx, cy, cz]: Vec3 = [18.2 * s, -1, 78.9];
  part('frame-shoulder', xdrum([14.6 * s, cy, cz], 4.2, 6, s, 16));
  const round = (r: number, x: number): Vec3[] =>
    Array.from({ length: 16 }, (_, i): Vec3 => {
      const a = ((i + 0.5) * Math.PI) / 8;
      return [cx + s * x, cy + r * Math.cos(a), cz + r * Math.sin(a)];
    });
  const spoke = (deg: number) => {
    const a = (deg * Math.PI) / 180;
    return at([cx, cy, cz], [0, -Math.sin(a), Math.cos(a)]);
  };
  const seams = { gap: 0.4, depth: 0.55, bevel: 0.24 };
  part(
    'shoulder',
    plates([...round(5.6, -4.1), ...round(6.4, -3.2), ...round(6.4, 1.1)], {
      ...seams,
      cuts: [X(cx - s * 1.5), spoke(0), spoke(90)],
    }),
  );
  // Outer band in short segments round an open wheel.
  part(
    'shoulder-band',
    plates(
      [
        ...round(6.3, 1.2),
        ...round(6.95, 1.7),
        ...round(6.95, 3.3),
        ...round(5.6, 4.5),
      ],
      { ...seams, cuts: [22.5, 67.5, 112.5, 157.5].map(spoke) },
    ),
  );
  const out = (m: Mesh, x: number): Mesh =>
    facePart([cx + s * x, cy, cz], [s, 0, 0], m);
  part('hub-ring', out(ring(2.9, 4.4, 1.1, 0.25, 18), 3.9));
  part('frame-hub', out(drum(3.1, 0.7, 18), 3.9));
  part('hub', out(bolt(1.4, 0.9), 4.3));
  const upper = limb(elbow, [19.8 * s, -1.6, 76.2], s);
  const sleeve = shell(
    [
      [2, -3.4, 3.5, -3.8, 3.7, 1.2],
      [4.4, -3.9, 4.1, -4.4, 4.3, 1.4],
      [11, -3.5, 3.8, -4.1, 4, 1.4],
      [14, -2.6, 2.9, -3.1, 3.1, 1.1],
    ],
    { cuts: [Z(5.2)], gap: 0.34, bevel: 0.34 },
  );
  part('upper', upper(sleeve));
  part(
    'upper-panel',
    upper(on(sleeve, [1, 0, 0.1]).put(panel(4, 3.6, 0.35, 0.7), 0, -0.4)),
  );
  part(
    'upper-tile',
    upper(on(sleeve, [0, 1, 0.1]).put(panel(3.6, 3.4, 0.3, 0.6), 0, -0.4)),
  );
  // The elbow is a disc seen from the side.
  part('frame-elbow', xdrum(elbow, 4.1, 7.6, s, 18));
  part(
    'elbow',
    facePart(
      [elbow[0] + s * 3.4, elbow[1], elbow[2]],
      [s, 0, 0],
      ring(1.5, 3.7, 1, 0.25, 18),
    ),
  );
}

export function arm(add: AddPart, s: Side): void {
  const part: AddPart = (name, m) => add((s > 0 ? 'ra-' : 'la-') + name, m);
  if (s > 0) {
    shoulder(part, s, [24.8, -5.6, 63]);
    gunArm(part);
  } else {
    const elbow: Vec3 = [-26.6, -5.6, 64];
    shoulder(part, s, elbow);
    handArm(part, elbow);
  }
}

/** Housing in place of a hand. It ends in a flat eight-sided face, so a gun
 * carries on in the same line. */
function gunArm(part: AddPart): void {
  const [x, z] = [25.9, 59.5];
  const tube = (y0: number, y1: number, r: number, cut = 0.36): Mesh =>
    tunnel(
      [
        [y0, x - r, x + r, z - r, z + r, r * 0.6],
        [y1, x - r, x + r, z - r, z + r, r * 0.6],
      ],
      cut,
    );
  part(
    'housing-rear',
    tunnel([
      [-10.2, x - 3.9, x + 3.9, z - 3.9, z + 3.9, 2.4],
      [-8.4, x - 4.7, x + 4.7, z - 4.7, z + 4.7, 2.9],
      [-6.2, x - 4.8, x + 4.8, z - 4.8, z + 4.8, 2.9],
    ]),
  );
  part('frame-housing', tube(-7, 7, 4.35));
  part('housing', tube(-5.8, 4.6, 4.75));
  // Ribs along the upper and outer sides.
  for (const [i, deg] of [0, 45, 90, 135].entries()) {
    const a = (deg * Math.PI) / 180;
    const n: Vec3 = [Math.cos(a), 0, Math.sin(a)];
    const r = deg % 90 ? 4.75 * 1.4142 - 1.33 * 1.4142 : 4.75;
    part(
      'housing-rib-' + i,
      facePart(
        [
          x + n[0] * (deg % 90 ? r - 0.05 : r),
          -0.6,
          z + n[2] * (deg % 90 ? r - 0.05 : r),
        ],
        n,
        extrude(octagon(8.6, 1.5, 0.35), -0.7, 0.42, 0.18),
        [n[2], 0, -n[0]],
      ),
    );
  }
  part('band', tube(-3.4, -1.4, 5.3, 0.3));
  part('band-lug', box(x - 1, x + 1, -3.7, -1.1, z + 5, z + 6.1, 0.25));
  const eight = octagon(10.4, 10.4, 3.04);
  const end = (m: Mesh): Mesh => facePart([x, 0, z], [0, 1, 0], m);
  part('muzzle-ring', end(rim(eight, 0.75, 5, 8.6, 0.3)));
  part('muzzle-face', end(extrude(octagon(8.9, 8.9, 2.6), 4.4, 8.6, 0.12)));
  const breech = tunnel(
    [
      [-13, 22.6, 30, 51.8, 56.4, 1],
      [-11.6, 22, 30.8, 51, 57.2, 1.2],
      [-0.6, 22, 30.8, 51, 57.2, 1.2],
      [1.6, 22.8, 30, 52.6, 57, 1],
    ],
    0.34,
    [Y(-3.2)],
  );
  part('breech', breech);
  // Four slanted slots in the outer side of the block.
  for (let i = 0; i < 4; i++)
    part(
      'frame-slot-' + i,
      tile(
        [30.75, -10 + i * 1.6, 54],
        [1, 0, 0],
        0.75,
        2.9,
        0.12,
        0.12,
        [0, 0.35, 1],
      ),
    );
  part('breech-panel', tile([30.75, -1.7, 54], [1, 0, 0], 1.7, 2.7, 0.35, 0.3));
  part(
    'exhaust',
    facePart([x, -10, z], [0, -1, 0], ring(1.7, 2.9, 1.6, 0.25, 18)),
  );
  part('frame-exhaust', facePart([x, -10, z], [0, -1, 0], drum(1.9, 0.7, 18)));
}

/** Forearm with a fist and a level gun case along its outer edge. */
function handArm(part: AddPart, elbow: Vec3): void {
  const wrist: Vec3 = [-31.2, 7.8, 59.6];
  const lower = limb(elbow, wrist, -1, [0, 0, 1]);
  const sleeve = shell(
    [
      [-3.6, -3.2, 3.4, -3.4, 3, 1.1],
      [-1, -4.2, 4.4, -4.5, 4.1, 1.4],
      [9.8, -4.3, 4.5, -4.6, 4.3, 1.4],
      [13, -3.6, 3.8, -3.8, 3.5, 1.3],
    ],
    { cuts: [Z(1.6), Z(9.6)], gap: 0.36, bevel: 0.34 },
  );
  part('forearm', lower(sleeve));
  for (const [i, dir] of (
    [
      [-1, 0, 0],
      [0, -1, 0],
    ] as Vec3[]
  ).entries())
    part(
      'forearm-panel-' + i,
      lower(on(sleeve, dir).put(panel(3.8, 4.6, 0.35, 0.7))),
    );
  const box8 = (y: number, x: number, z: number, k: number, c: number) =>
    [y, x - 3.1 * k, x + 3.1 * k, z - 3.2 * k, z + 3.2 * k, c] as [
      number,
      number,
      number,
      number,
      number,
      number,
    ];
  const gunCase = tunnel(
    [
      box8(-5.4, -32.8, 63.8, 0.75, 1),
      box8(-3.8, -32.9, 63.8, 1, 1.5),
      box8(6.2, -33.9, 63.4, 1, 1.5),
      box8(7, -33.9, 63.4, 0.93, 1.4),
    ],
    0.32,
    [Y(-0.4), Y(4.4)],
  );
  part('case', gunCase);
  part(
    'case-face',
    facePart([-33.9, 6.6, 63.4], [0, 1, 0], panel(4.9, 5, 1.2, 1.2)),
  );
  part(
    'case-panel',
    facePart(
      [-36.4, 2, 63.6],
      [-1, 0, 0],
      yaw(panel(3.2, 2.8, 0.35, 0.5), 0, 0, 5.7),
    ),
  );
  part('case-lug', box(-34.3, -32.5, -2.8, -1.2, 66.7, 67.5, 0.2));
  fist(part, 'hand-', wrist, elbow, -1, 1.38);
}
