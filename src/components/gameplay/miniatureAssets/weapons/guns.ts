/**
 * Original display geometry for offline weapon modules, ported unchanged
 * from the 2026-12-17 weapon study. Native module coordinates: the plug is
 * at the origin, the bore points along +Y and +Z is up. Keep every
 * expression as written: the reviewed GLB bytes depend on float rounding.
 * @spec openspec/changes/render-battle-miniatures/specs/unit-sprite-system/spec.md
 */
import {
  M,
  type Sculpt,
  type XY,
} from '@/components/gameplay/miniatureWorkshop/sculpture/sculpt';

const {
  Armor: blue,
  Frame: graphite,
  Weapon: steel,
  Eye: glass,
  Glint: glint,
} = M;

export interface IModuleOptions {
  readonly size: number;
  readonly rating?: number;
  readonly variant?: string;
  /** Fitted gallery nozzles need a visible recess inside the lip. */
  readonly recessedNozzle?: boolean;
}

export const polygon = (w: number, h: number, b: number, z = 0): XY[] => [
  [-w / 2 + b, z - h / 2],
  [w / 2 - b, z - h / 2],
  [w / 2, z - h / 2 + b],
  [w / 2, z + h / 2 - b],
  [w / 2 - b, z + h / 2],
  [-w / 2 + b, z + h / 2],
  [-w / 2, z + h / 2 - b],
  [-w / 2, z - h / 2 + b],
];

export function plate(
  f: Sculpt,
  name: string,
  paint: M,
  from: number,
  to: number,
  w: number,
  h: number,
  b: number,
  edge = 0.07,
  z = 0,
): void {
  f.panel(name, paint, polygon(w, h, b, z), from, to, f.close ? edge : 0, 0);
}

/** A rod at studio detail, a plain lathe on the board. */
export function shaft(
  f: Sculpt,
  name: string,
  paint: M,
  y0: number,
  y1: number,
  radius: number,
  bevel = 0.045,
  n?: number,
  center: XY = [0, 0],
): void {
  const [x, z] = center;
  if (f.close) f.rod(name, paint, [x, y0, z], [x, y1, z], radius, bevel, n);
  else
    f.lathe(
      name,
      paint,
      [x, y0, z],
      [x, y1, z],
      [
        [0, radius],
        [1, radius],
      ],
      Math.min(n ?? 10, 10),
    );
}

export function screw(
  f: Sculpt,
  key: string,
  x: number,
  y: number,
  z: number,
  r = 0.066,
): void {
  if (!f.close) return;
  shaft(f, key + '-seat', graphite, y - 0.046, y + 0.012, r * 1.48, 0.009, 8, [
    x,
    z,
  ]);
  shaft(f, key + '-head', steel, y, y + 0.044, r, 0.011, 6, [x, z]);
}

function optical(f: Sculpt, y: number, r: number, material: M = glass) {
  const N = f.close ? 24 : 12;
  f.lathe(
    'optic',
    material,
    [0, y - 0.12, 0],
    [0, y, 0],
    f.close
      ? [
          [0, r * 0.94],
          [0.62, r],
          [0.89, r * 0.82],
          [1, r * 0.54],
        ]
      : [
          [0, r],
          [1, r * 0.83],
        ],
    N,
  );
  if (f.close)
    shaft(f, 'reflection', glint, y - 0.026, y + 0.006, r * 0.165, 0.006, 8, [
      -r * 0.39,
      r * 0.35,
    ]);
}

export function muzzle(
  f: Sculpt,
  reach: number,
  r: number,
  iris: number,
  kind: string,
): void {
  const front = reach;
  const cone = kind === 'ppc';
  const light = iris > 0;
  const inside = light ? 0.57 : 0.71;
  const thickness = cone ? 0.59 : light ? 0.46 : Math.max(0.42, 1.02 * r);
  const outside: XY[] =
    kind === 'scatter'
      ? [
          [0, 0.788],
          [0.49, 0.907],
          [0.79, 0.966],
          [0.81, 1],
        ]
      : kind === 'arrow'
        ? [
            [0, 0.94],
            [0.06, 0.94],
            [0.07, 1],
            [0.32, 1],
            [0.35, 0.98],
            [0.39, 0.92],
            [0.735, 0.92],
            [0.755, 1],
          ]
        : [
            [0, 0.9],
            [0.035, 0.964],
            [0.54, 0.964],
            [0.557, 1],
          ];
  const profile: XY[] =
    !light && r > 0.58
      ? [
          // The map crown of a scatter gun keeps the gallery taper.
          ...(f.close || kind === 'scatter'
            ? outside
            : ([
                [0, 0.928],
                [0.72, 1],
              ] as XY[])),
          [0.94, 1],
          [1, 0.955],
          [1, inside + 0.044],
          [0.951, inside],
          [0.19, inside],
        ].map(([t, k]): XY => [t, k * r])
      : f.close
        ? [
            [0, 0.91 * r],
            [0.13, r],
            [0.76, r],
            [1, 0.9 * r],
            [1, (inside + 0.075) * r],
            [0.84, inside * r],
            [0.19, inside * r],
          ]
        : [
            [0, r],
            [0.84, r],
            [1, 0.92 * r],
            [1, inside * r],
            [0.19, inside * r],
          ];
  f.lathe(
    'crown',
    steel,
    [0, front - thickness, 0],
    [0, front, 0],
    profile,
    f.close ? 24 : 12,
  );
  shaft(
    f,
    'bore',
    graphite,
    front - thickness * 0.87,
    front - thickness * (light ? 0.58 : 0.688),
    inside * r * 1.01,
    0.009,
    f.close ? 24 : 12,
  );
  if (light) {
    const edge = front - thickness * 0.48;
    shaft(
      f,
      'iris-seat',
      steel,
      front - thickness * 0.65,
      edge,
      iris * 1.22,
      0.023,
    );
    optical(f, edge + 0.051, iris);
  }
  if (f.close)
    for (let i = 0; i < 6; i++) {
      const angle = (i * Math.PI) / 3;
      const x = Math.cos(angle) * r * 0.78,
        z = Math.sin(angle) * r * 0.78;
      shaft(
        f,
        'retainer-' + i,
        graphite,
        front - 0.02,
        front + 0.008,
        0.036 * r,
        0.003,
        6,
        [x, z],
      );
    }
}

export function breech(f: Sculpt, end: number, w: number, h: number): void {
  const L = end;
  plate(f, 'heel', graphite, 0, 0.54, w * 0.76, h * 0.81, 0.27, 0.066);
  if (f.close) plate(f, 'gasket', steel, 0.32, 0.72, w * 0.93, h * 0.88, 0.29);
  plate(
    f,
    'receiver',
    graphite,
    0.46,
    L + 0.06,
    w * 0.91,
    h * 0.97,
    0.31,
    0.072,
  );
  plate(f, 'mantlet', blue, 0.67, L - 0.16, w, h, 0.37, 0.079);
  plate(
    f,
    'flange',
    steel,
    L - 0.27,
    L + 0.14,
    w * 0.94,
    h * 0.92,
    0.29,
    0.058,
  );
  if (f.close)
    plate(
      f,
      'shadow',
      graphite,
      L + 0.04,
      L + 0.18,
      w * 0.85,
      h * 0.84,
      0.24,
      0.042,
    );
  // A continuous spine and vents follow the receiver. Only the outer shell is enamel.
  const y = (L + 0.52) / 2;
  if (f.close)
    f.panel(
      'backbone',
      graphite,
      polygon(w * 0.49, 0.28, 0.075, h * 0.48),
      0.55,
      L - 0.02,
      0.036,
      0,
    );
  f.panel(
    'cowl',
    blue,
    polygon(w * 0.4, f.close ? 0.22 : 0.35, 0.06, h * 0.535),
    0.66,
    L - 0.16,
    f.close ? 0.038 : 0,
    0,
  );
  if (f.close)
    for (let j = 0; j < 4; j++) {
      f.block(
        'vent-' + j,
        graphite,
        [0, 0.79 + ((L - 1.16) * j) / 3, h * 0.535 + 0.103],
        [w * 0.28, 0.086, 0.045],
        0.014,
        0.08,
      );
    }
  for (const s of [-1, 1] as const) {
    const side = f.frame('side' + s, [s * (w * 0.5 - 0.014), 0, 0], {
      yaw: -s * 90,
    });
    const D = L - 0.92;
    if (f.close)
      side.panel(
        'access',
        steel,
        polygon(D, 0.94, 0.17).map(([x, z]): XY => [x - s * y, z - 0.08]),
        -0.12,
        0.042,
        0.035,
        0,
      );
    if (f.close) {
      side.panel(
        'inset',
        graphite,
        polygon(D * 0.78, 0.61, 0.075).map(
          ([x, z]): XY => [x - s * y, z - 0.07],
        ),
        0.034,
        0.061,
        0.01,
        0,
      );
      for (let j = 0; j < 3; j++)
        side.panel(
          'slat-' + j,
          steel,
          polygon(D * 0.067, 0.46, 0.024).map(
            ([x, z]): XY => [
              x - s * y + (j - 1) * D * 0.191 + 0.28 * z,
              z - 0.07,
            ],
          ),
          0.057,
          0.099,
          0.009,
          0,
        );
      screw(
        f,
        'lock-' + s + '-top',
        s * 0.316 * w,
        L + 0.179,
        h * 0.265,
        0.048,
      );
      screw(
        f,
        'lock-' + s + '-low',
        s * 0.316 * w,
        L + 0.179,
        -h * 0.265,
        0.048,
      );
    }
  }
}

export { laser, mg, ppc } from './energyGuns';
