/**
 * The upper arms sweep aft and the forearms come forward again. Bearings,
 * straps, thumbs and finger segments follow the same two articulated axes.
 * @spec openspec/changes/render-battle-miniatures/specs/unit-sprite-system/spec.md
 */
import { normalize } from '@/components/gameplay/tabletop/mechMeshGround';

import { M, Sculpt, add, mul, sub, type P } from '../sculpt';
import { forearm, hand } from './forearm';

function pauldron(arm: Sculpt) {
  const p = arm.frame('pauldron', [19.7, -4.37, 83.46]);
  // A spheroidal upper casting with a rolled lower edge. The outer panel
  // seam rises at the tip, then falls away around the sides.
  p.shell(
    'bowl',
    M.Armor,
    [
      [-5.45, 0.37, 0, 12.8, 13.2, 1, -0.05, -0.12],
      [-4.83, 0.35, 0, 15.86, 15.46, 1, -0.055, -0.12],
      [-2.51, 0.21, 0, 17.49, 17.4, 1, -0.036, -0.1],
      [-0.26, 0.09, 0, 17.8, 17.99, 1],
      [1.43, 0.04, 0.01, 17.61, 17.73, 1],
      [3.38, 0, 0.05, 16.41, 16.61, 1],
      [5.24, 0, 0.06, 14.25, 14.56, 1],
      [6.84, 0, 0.09, 11.21, 11.59, 1],
      [8.1, 0, 0.12, 7.67, 7.96, 1],
      [8.74, 0, 0.12, 3.54, 3.91, 1],
      [8.94, 0, 0.12, 1.05, 1.1, 1],
    ],
    arm.close ? 10 : 6,
  );
  const dome = p.map('dome', ([x, y, z]) => [x, y, z + 0.014 * x * x]);
  dome.shell(
    'bead',
    M.Frame,
    [
      [1.18, 0.04, 0.02, 17.71, 17.99, 1],
      [1.36, 0.04, 0.02, 17.94, 18.19, 1],
      [1.68, 0.06, 0.02, 17.84, 18.08, 1],
    ],
    arm.close ? 10 : 6,
  );
  dome.shell(
    'crown',
    M.Armor,
    [
      [1.64, 0.04, 0.03, 17.8, 18.12, 1],
      [2.01, 0.05, 0.03, 17.79, 18.26, 1],
      [3.29, 0.06, 0.03, 16.53, 17.53, 1],
      [4.69, 0.07, 0.04, 14.82, 16.18, 1],
      [5.89, 0.07, 0.05, 13.18, 14.37, 1],
      [7.04, 0.07, 0.06, 10.8, 11.85, 1],
      [7.92, 0.08, 0.06, 8.35, 9.43, 1],
      [8.61, 0.08, 0.06, 5.9, 6.75, 1],
      [9.07, 0.08, 0.07, 3.34, 3.96, 1],
      [9.22, 0.08, 0.07, 1.14, 1.29, 1],
    ],
    arm.close ? 11 : 6,
  );
  p.shell('skirt-lining', M.Weapon, [
    [-5.71, 0.32, -0.47, 17.42, 18.01, 1, 0.035, -0.155],
    [-5.31, 0.32, -0.44, 18.45, 19.42, 1, 0.035, -0.155],
    [-2.31, 0.32, -0.44, 18.24, 19.36, 1, 0.035, -0.155],
    [-2, 0.32, -0.44, 17.8, 18.36, 1, 0.035, -0.155],
  ]);
  p.shell('rolled-skirt', M.Armor, [
    [-5.36, 0.32, -0.47, 18.14, 18.92, 1, 0.035, -0.155],
    [-5.07, 0.32, -0.44, 18.98, 19.92, 1, 0.035, -0.155],
    [-4.47, 0.32, -0.43, 19.43, 20.37, 1, 0.035, -0.155],
    [-2.56, 0.32, -0.43, 19.44, 20.39, 1, 0.035, -0.155],
    [-1.99, 0.32, -0.43, 18.91, 19.8, 1, 0.035, -0.155],
    [-1.78, 0.32, -0.43, 18.02, 18.83, 1, 0.035, -0.155],
  ]);
  // Transverse straps follow the full circumference at the inboard half.
  p.lathe(
    'crown-gasket',
    M.Weapon,
    [-3.83, -0.1, 0.53],
    [0.62, -0.1, 0.53],
    [
      [0, 8.52],
      [0.08, 9.11],
      [0.91, 9.12],
      [1, 8.79],
    ],
    arm.close ? 40 : 20,
  );
  p.lathe(
    'crown-strap',
    M.Armor,
    [-3.78, -0.13, 0.72],
    [0.43, -0.13, 0.72],
    [
      [0, 8.58],
      [0.12, 9.14],
      [0.43, 9.44],
      [0.88, 9.41],
      [1, 9.13],
    ],
    arm.close ? 40 : 20,
  );
  if (p.fine)
    for (let i = 0; i < 9; i++) {
      const angle = -0.28 + i * 0.43,
        y = Math.cos(angle),
        z = Math.sin(angle);
      const section = p.frame(
        'band-' + i,
        [-1.52, -0.13 + 9.31 * y, 0.72 + 9.31 * z],
        { pitch: (-angle * 180) / Math.PI },
      );
      section.block('land', M.Frame, [0, 0, 0], [3.61, 0.31, 0.18], 0.07, 0.44);
    }
  for (const dir of [-1, 1]) {
    const k = dir > 0 ? 'forward' : 'aft';
    p.panel(
      'lug-' + k,
      M.Armor,
      [
        [-4.46, -6.19],
        [-1.91, -6.19],
        [1.72, -5.74],
        [2.13, -3.36],
        [-0.76, 0.12],
        [-3.69, 0.02],
        [-4.77, -1.21],
      ],
      6.49 * dir,
      9.75 * dir,
      0.49,
      0.68,
      0.012,
      -0.09 * dir,
    );
    p.rod(
      'socket-' + k,
      M.Frame,
      [-1.56, 9.11 * dir, -2.82],
      [-1.56, 10.26 * dir, -2.82],
      1.76,
      0.23,
    );
    p.rod(
      'pivot-' + k,
      M.Trim,
      [-1.56, 9.97 * dir, -2.82],
      [-1.56, 10.51 * dir, -2.82],
      1.29,
      0.19,
    );
    if (p.fine)
      p.block(
        'key-' + k,
        M.Frame,
        [-1.56, 10.5 * dir, -2.82],
        [0.3, 0.25, 2.09],
        0.08,
      );
  }
}

const elbow: P = [25.02, -10.62, 64.67];
const wrist: P = [31.52, 1.26, 47.94];
/** Local vertical follows the long bone. Local X stays level in depth. */
function along(arm: Sculpt, name: string, origin: P, end: P): Sculpt {
  const z = normalize(sub(end, origin));
  const x = normalize([z[2], 0, -z[0]]);
  const y: P = [x[2] * z[1], z[2] * x[0] - z[0] * x[2], -z[1] * x[0]];
  return arm.map(name, ([u, v, w]) =>
    add(origin, add(mul(x, u), add(mul(y, v), mul(z, w)))),
  );
}

function bicep(arm: Sculpt) {
  const u = along(arm, 'bicep', elbow, [20.61, -4.62, 82.6]).map(
    'casting',
    ([x, y, z]) => [x * (x < 0 ? 1 : 0.916), y, z],
  );
  u.shell('muscle', M.Frame, [
    [1.2, 0, 0.26, 8.39, 9.53, 0.62],
    [2.8, 0, 0.28, 10.13, 11.49, 0.48],
    [6, 0.19, 0.24, 10.95, 11.99, 0.47],
    [13.41, 0.28, 0.24, 11.72, 12.68, 0.43],
    [16.24, 0.21, 0, 10.51, 11.83, 0.42],
    [18, 0, 0, 9.33, 10.33, 0.55],
  ]);
  u.shell('sleeve', M.Armor, [
    [3.4, 0.42, -0.18, 9.57, 10.23, 0.4],
    [5.24, 0.47, -0.03, 11.4, 12.36, 0.36],
    [6.44, 0.54, 0.02, 11.53, 12.48, 0.34],
    [15.4, 0.49, 0.09, 11.84, 12.65, 0.33],
    [16.63, 0.45, 0, 10.87, 11.49, 0.4],
  ]);
  u.panel(
    'rear-tile',
    M.Armor,
    [
      [-2.54, 7.12],
      [1.69, 7.12],
      [2.15, 15.56],
      [-2.79, 15.56],
    ],
    -4.72,
    -6.79,
    0.33,
    0.36,
  );
  u.panel(
    'rail',
    M.Armor,
    [
      [1.91, 5.58],
      [4.93, 6.45],
      [5.34, 14.76],
      [1.96, 15.35],
    ],
    2.26,
    6.03,
    0.35,
    0.46,
    -0.26,
  );
  u.panel(
    'cap',
    M.Frame,
    [
      [-3.88, 5.16],
      [2.11, 5.16],
      [2.02, 14.72],
      [-3.76, 14.46],
    ],
    3.89,
    6.36,
    0.52,
    0.56,
  );
  const flank = u.map('outer', ([v, b, z]) => [b, v, z], true);
  flank.panel(
    'tricep',
    M.Armor,
    [
      [-3.89, 5.99],
      [2.72, 5.26],
      [3.96, 6.47],
      [4.44, 14.62],
      [-3.53, 15.43],
    ],
    4.45,
    6.32,
    0.41,
    0.37,
  );
  for (const s of [-1, 1])
    for (let i = 0; i < 2; i++)
      u.block(
        'lug-' + s + '-' + i,
        M.Frame,
        [4.61, 4.88 * s, 8.64 + 2.31 * i],
        [1.63, 1.31, 1.08],
        0.19,
        0.38,
      );
}

function hinge(arm: Sculpt) {
  const e = arm.frame('elbow', elbow, { roll: -15.5 });
  e.rod('spindle', M.Frame, [-5.26, 0, 0], [5.19, 0, 0], 4.85, 0.59);
  for (const s of [-1, 1]) {
    e.rod(
      'bearing-' + s,
      M.Weapon,
      [2.6 * s, 0, 0],
      [4.59 * s, 0, 0],
      5.39,
      0.3,
    );
    e.rod('rim-' + s, M.Armor, [3.69 * s, 0, 0], [4.96 * s, 0, 0], 5.12, 0.38);
    e.rod('boss-' + s, M.Frame, [4.43 * s, 0, 0], [5.46 * s, 0, 0], 2.79, 0.32);
  }
  e.block('stop', M.Armor, [0, -4.9, 0.57], [4.14, 2.35, 3.71], 0.66, 0.42);
}

export function arms(upper: Sculpt): void {
  for (const s of [-1, 1] as const) {
    const arm = upper.frame(s > 0 ? 'right-arm' : 'left-arm', [0, 0, 0], {}, s);
    pauldron(arm);
    bicep(arm);
    hinge(arm);
    const f = along(arm, 'forearm', wrist, elbow);
    forearm(f);
    hand(f);
  }
}
