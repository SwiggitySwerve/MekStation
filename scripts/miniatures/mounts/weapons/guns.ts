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
          ...(f.close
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

export function laser(f: Sculpt, { size, variant }: IModuleOptions): void {
  const er = variant === 'er',
    heavy = variant === 'heavy' || variant === 'improved-heavy';
  const L = 1.83 + 0.32 * size;
  const end = 3.77 + size * 1.175 + (er ? 0.92 : 0);
  const r = (0.53 + size * 0.103) * (heavy ? 1.11 : 1);
  breech(f, L, 2.5 + size * 0.26, 1.96 + 0.21 * size);
  const y = L + 0.11;
  f.lathe(
    'sleeve',
    steel,
    [0, y, 0],
    [0, end - 0.2, 0],
    [
      [0, r * 1.42],
      [0.095, r * 1.42],
      [0.16, r * 1.16],
      [0.57, r * 0.93],
      [0.8, r * 0.85],
      [1, r * 0.85],
    ],
    f.close ? 24 : 12,
  );
  shaft(f, 'insulator', graphite, y + 0.15, y + 0.46, r * 1.465, 0.042);
  const n = f.close ? (er ? 5 : 3) : 2;
  for (let i = 0; i < n; i++) {
    const t = y + 0.52 + i * (((end - y - 0.99) * 0.5) / n);
    shaft(
      f,
      'fin-' + i,
      i === 0 ? blue : steel,
      t,
      t + (f.close ? 0.115 : 0.16),
      r * ((i === 0 ? 1.393 : 1.31) - i * 0.04),
      0.026,
      f.close ? 16 : 10,
    );
  }
  const lensR = r * (heavy ? 0.43 : 0.345);
  const front = end - 0.86;
  shaft(f, 'nose', graphite, front, end - 0.19, r * 1.025, 0.075);
  shaft(f, 'marking', blue, front + 0.08, front + 0.205, r * 1.035, 0.021);
  muzzle(f, end, r * 1.075, lensR, 'laser');
  if (heavy) radiators(f, y, front, r, variant === 'improved-heavy');
  if (variant === 're-engineered') capacitors(f, y, front, r);
  // Bombast: a large charge drum around the rear of the sleeve.
  if (variant === 'bombast') {
    shaft(f, 'charge', blue, y + 0.42, y + 1.42, r * 1.72, 0.06);
    for (const [i, t] of [y + 0.5, y + 1.22].entries())
      shaft(f, 'charge-ring' + i, steel, t, t + 0.12, r * 1.78, 0.02);
  }
}

/** Re-engineered lasers: two capacitor cells along the sleeve's flanks. */
function capacitors(f: Sculpt, y: number, front: number, r: number): void {
  for (const s of [-1, 1]) {
    const cell = f.frame('cell' + s, [s * r * 1.28, 0, -r * 0.3]);
    shaft(cell, 'can', steel, y + 0.25, front - 0.1, r * 0.38, 0.04, 12);
    shaft(cell, 'cap', blue, front - 0.1, front + 0.08, r * 0.32, 0.02, 12);
    shaft(cell, 'band', blue, y + 0.4, y + 0.55, r * 0.41, 0.02, 12);
  }
}

/** Heavy lasers: flat radiator fins either side of the sleeve. The improved
 * heavy adds coolant lines over the top and a painted collar. */
function radiators(
  f: Sculpt,
  y: number,
  front: number,
  r: number,
  improved: boolean,
): void {
  const count = f.close ? 4 : 3;
  const pitch = (front - y - 0.95) / count;
  for (const s of [-1, 1])
    for (let j = 0; j < count; j++)
      f.block(
        'radiator' + s + '-' + j,
        j === 0 ? blue : steel,
        [s * r * 1.42, y + 0.72 + j * pitch, -r * 0.05],
        [r * 0.52, pitch * 0.55, r * 1.75],
        0.02,
        0.05,
      );
  if (!improved) return;
  for (const s of [-1, 1]) {
    const line = f.frame('coolant' + s, [s * r * 0.48, 0, r * 1.2]);
    shaft(line, 'pipe', steel, y + 0.1, front + 0.35, r * 0.13, 0.02, 8);
  }
  shaft(f, 'collar', blue, front - 0.35, front - 0.08, r * 1.2, 0.02);
}

export function ppc(f: Sculpt, { size, variant }: IModuleOptions): void {
  const er = variant === 'er';
  const snub = variant === 'snub';
  const L = 2.43 + 0.12 * size;
  const end = snub ? 6.26 : 6.43 + size * 1.26 + (er ? 1.14 : 0);
  const r = 0.71 + 0.125 * size;
  breech(f, L, 2.93 + 0.228 * size, 2.77 + size * 0.19);
  const start = L + 0.1,
    stop = end - 1.42;
  shaft(f, 'barrel', graphite, start, stop + 0.69, r * 0.96, 0.068);
  shaft(f, 'clamp', steel, start - 0.03, start + 0.38, r * 1.36, 0.078);
  const n = f.close ? (er ? 7 : 5) : 3;
  for (let i = 0; i < n; i++) {
    const p = (stop - start - 0.58) / n,
      y = start + 0.44 + i * p;
    const a = r * (1.23 - (0.12 * i) / n);
    shaft(
      f,
      'inductor-' + i,
      steel,
      y,
      y + 0.66 * p,
      a,
      0.041,
      f.close ? 18 : 10,
    );
    if (f.close)
      shaft(
        f,
        'insulator-' + i,
        graphite,
        y + 0.44 * p,
        y + 0.59 * p,
        a + 0.009,
        0.012,
        18,
      );
  }
  for (const side of [-1, 1]) {
    const x = side * r * 1.23;
    const guard = f.frame('rail' + side, [x, 0, 0]);
    plate(
      guard,
      'beam',
      graphite,
      start - 0.12,
      stop + 0.3,
      r * 0.31,
      r * 0.65,
      0.072,
      0.063,
    );
    if (f.close)
      plate(
        guard,
        'fin',
        steel,
        start - 0.03,
        stop + 0.16,
        r * 0.235,
        r * 0.47,
        0.034,
        0.028,
      );
    if (f.close) {
      shaft(guard, 'cap', steel, stop + 0.19, stop + 0.36, r * 0.124, 0.021, 8);
      for (const [i, y] of [start + 0.24, stop - 0.14].entries())
        guard.block(
          'bridge-' + i,
          steel,
          [0, y, 0],
          [r * 0.46, 0.23, r * 0.77],
          0.045,
          0.09,
        );
    }
  }
  f.lathe(
    'concentrator',
    steel,
    [0, stop - 0.18, 0],
    [0, end - 0.3, 0],
    [
      [0, 1.12 * r],
      [0.17, 1.2 * r],
      [0.32, 1.2 * r],
      [0.4, 1.04 * r],
      [0.8, 0.99 * r],
      [0.88, 1.09 * r],
      [1, 1.09 * r],
    ],
    f.close ? 24 : 12,
  );
  shaft(f, 'band', graphite, stop + 0.34, stop + 0.63, r * 1.094, 0.055);
  if (f.close)
    shaft(f, 'line', blue, stop + 0.39, stop + 0.48, r * 1.102, 0.011);
  muzzle(f, end, r * 1.12, 0.36 * r, 'ppc');
}

export function mg(f: Sculpt): void {
  plate(f, 'shoe', graphite, 0, 1.8, 1.71, 1.53, 0.26, 0.095);
  plate(f, 'shroud', steel, 0.53, 2.03, 1.54, 1.34, 0.19, 0.04);
  plate(f, 'ridge', blue, 0.25, 1.71, 1.065, 0.26, 0.092, 0.035, 0.74);
  plate(f, 'flange', graphite, 1.84, 2.22, 1.274, 1.11, 0.26, 0.061);
  shaft(f, 'sleeve', steel, 2.1, 3.12, 0.494, 0.047, 12);
  shaft(f, 'barrel', graphite, 2.6, 5.86, 0.304, 0.036, f.close ? 16 : 10);
  for (let i = 0; i < (f.close ? 5 : 2); i++)
    shaft(
      f,
      'rib-' + i,
      steel,
      3.17 + i * 0.238,
      3.27 + i * 0.238,
      0.38,
      0.012,
      10,
    );
  shaft(f, 'brace', steel, 4.91, 5.12, 0.375, 0.025, 12);
  muzzle(f, 6.13, 0.443, 0, 'machine');
  if (f.close)
    for (const s of [-1, 1]) {
      f.block(
        'feed-' + s,
        steel,
        [s * 0.84, 1.1, 0],
        [0.19, 0.94, 0.57],
        0.055,
        0.12,
      );
      for (let j = 0; j < 3; j++)
        f.block(
          'feed-notch-' + s + '-' + j,
          graphite,
          [s * 0.93, 0.88 + j * 0.22, 0],
          [0.07, 0.112, 0.37],
          0.01,
          0.04,
        );
    }
}
