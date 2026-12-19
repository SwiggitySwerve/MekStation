/**
 * Missile racks and launcher face plates, ported unchanged from the weapon
 * study. A face plate is also a data primitive for pod housings.
 * @spec openspec/changes/render-battle-miniatures/specs/unit-sprite-system/spec.md
 */
import {
  M,
  type P,
  type Sculpt,
  type XY,
} from '@/components/gameplay/miniatureWorkshop/sculpture/sculpt';

import { plate, polygon, screw, shaft, type IModuleOptions } from './guns';

const { Armor: blue, Frame: graphite, Weapon: steel, Eye: glass } = M;

export interface ICells {
  readonly n: number;
  readonly cols: number;
  readonly width: number;
  readonly height: number;
  readonly depth?: number;
  readonly split?: boolean;
  /** Corner radius of the whole face; 0 keeps square corners. */
  readonly corner?: number;
}

/** A point of a `w` by `h` rectangle pulled onto its rounded corner of
 * radius `r`, when it lies beyond the corner's arc. */
function rounded([x, z]: XY, w: number, h: number, r: number): XY {
  const cx = w / 2 - r,
    cz = h / 2 - r;
  const dx = Math.abs(x) - cx,
    dz = Math.abs(z) - cz;
  const d = Math.hypot(dx, dz);
  if (dx <= 0 || dz <= 0 || d <= r) return [x, z];
  return [
    Math.sign(x) * (cx + (dx * r) / d),
    Math.sign(z) * (cz + (dz * r) / d),
  ];
}

/** The outline of a `w` by `h` section with corners of radius `r`,
 * counter-clockwise in x and z, with `steps` facets per corner. A short
 * land either side of each corner keeps the flat sides evenly shaded. */
export function roundedSection(
  w: number,
  h: number,
  r: number,
  steps: number,
): XY[] {
  const land = 0.03;
  const out: XY[] = [];
  for (const [q, sx, sz] of [
    [0, 1, 1],
    [1, -1, 1],
    [2, -1, -1],
    [3, 1, -1],
  ] as const) {
    const at = (a: number, along: number): XY => [
      sx * (w / 2 - r) + r * Math.cos(a) - along * Math.sin(a),
      sz * (h / 2 - r) + r * Math.sin(a) + along * Math.cos(a),
    ];
    const a0 = (q * Math.PI) / 2,
      a1 = ((q + 1) * Math.PI) / 2;
    out.push(at(a0, -land));
    for (let j = 0; j <= steps; j++)
      out.push(at(a0 + (a1 - a0) * (j / steps), 0));
    out.push(at(a1, land));
  }
  return out;
}

/** One face of `n` round bores in `cols` columns; the square outer edges
 * of neighbouring cells meet, so the face is one fused plate. */
export function cells(
  f: Sculpt,
  { n, cols, width, height, depth = 0, split = false, corner = 0 }: ICells,
): void {
  const rows = Math.ceil(n / cols),
    cz = (rows - 1) * 0.5;
  const step = Math.min((width - (split ? 0.23 : 0)) / cols, height / rows);
  const r = step * 0.394;
  const front = depth;
  const count = f.close ? 16 : 8;
  const ring = Array.from(
    { length: count },
    (_, j): XY => [
      Math.cos((2 * Math.PI * j) / count),
      Math.sin((2 * Math.PI * j) / count),
    ],
  );
  for (let i = 0; i < n; i++) {
    const row = Math.floor(i / cols),
      col = i % cols,
      used = Math.min(cols, n - row * cols);
    const x =
      (col - (used - 1) * 0.5) * step +
      (split ? (col < cols / 2 ? -0.1 : 0.1) : 0);
    const z = (cz - row) * step;
    const back = front - step * 0.52;
    // The square outer edges meet the next cell. The round return makes an actual hole.
    const perimeter = (y: number) =>
      ring.map(([u, v]): P => {
        const t = Math.max(Math.abs(u), Math.abs(v));
        const h =
          row === 0 && v > 0
            ? height / 2 - z
            : row === rows - 1 && v < 0
              ? height / 2 + z
              : step / 2;
        const w =
          col === 0 && u < 0
            ? width / 2 + x
            : col === used - 1 && u > 0
              ? width / 2 - x
              : step / 2;
        const point: XY = [x + (u * w) / t, z + (v * h) / t];
        const [px, pz] = corner ? rounded(point, width, height, corner) : point;
        return [px, y, pz];
      });
    const loop = (depth: number, radius: number) =>
      ring.map(
        ([u, v]): P => [
          x + r * radius * u,
          front - step * depth,
          z + r * radius * v,
        ],
      );
    const stations = [perimeter(back), perimeter(front), loop(0, 1)];
    if (f.close) stations.push(loop(0.047, 0.899));
    stations.push(loop(0.448, 0.875));
    f.loft('lip/' + i, steel, stations, true);
    const end = back + 0.317 * step * 0.52;
    // A dark, recessed end wall stays visibly below the front of the ring.
    f.lathe(
      'well/' + i,
      graphite,
      [x, back - 0.005, z],
      [x, end, z],
      [
        [0, r * 0.9],
        [1, r * 0.9],
      ],
      count,
    );
  }
}

/** A launcher face with `n` openings in `cols` columns, centred on the
 * plug. `split` divides the plate into two separately identified racks. */
export function face(
  f: Sculpt,
  n: number,
  cols: number,
  w: number,
  h: number,
  front: number,
  split: boolean,
): void {
  const perimeter = 0.14;
  const width = w - 2 * perimeter,
    height = h - 2 * perimeter;
  const r = Math.min(width / cols, height / Math.ceil(n / cols));
  const shoulder = front - r * 0.456;
  plate(
    f,
    'core',
    graphite,
    shoulder - 0.33,
    shoulder,
    w - 0.102,
    h - 0.102,
    0.181,
    0.039,
  );
  const end = front + 0.013;
  for (const side of [-1, 1]) {
    f.block(
      'cheek-' + side,
      steel,
      [side * (w * 0.5 - 0.074), (shoulder + end) * 0.5, 0],
      [0.145, end - shoulder + 0.101, h - 0.287],
      0.03,
      0.12,
    );
    f.block(
      'lintel-' + side,
      steel,
      [0, (shoulder + end) * 0.5, side * (h * 0.5 - 0.068)],
      [w - 0.18, end - shoulder + 0.093, 0.135],
      0.025,
      0.11,
    );
    if (f.close)
      for (const k of [-1, 1])
        screw(
          f,
          'pin-' + side + '-' + k,
          (w * 0.5 - 0.19) * k,
          end + 0.045,
          side * (h * 0.5 - 0.073),
          0.04,
        );
  }
  if (split)
    f.block(
      'web',
      steel,
      [0, (shoulder + end) * 0.5, 0],
      [0.119, end - shoulder + 0.083, h - 0.175],
      0.01,
      0.07,
    );
  cells(f, { n, cols, width, height, depth: front, split });
}

export interface IRackShape {
  readonly n: number;
  readonly cols: number;
  readonly w: number;
  readonly h: number;
  readonly end: number;
}

export function rack(f: Sculpt, options: IModuleOptions): void {
  const launcher = LAUNCHERS[options.variant ?? ''];
  if (launcher) return launcher(f, options);
  rackBody(f, rackShape(options));
}

/** Proportions of a plain LRM or SRM box rack of a rating. */
export function rackShape({ rating, variant }: IModuleOptions): IRackShape {
  const n = rating!;
  const short = variant === 'srm';
  const cols = short
    ? n === 2
      ? 2
      : n === 4
        ? 2
        : 3
    : n >= 15
      ? 5
      : n === 5
        ? 3
        : 4;
  const w = 3.95,
    h = short ? (n === 2 ? 1.77 : 2.75) : n === 20 ? 3.71 : 3.27;
  const end = short ? 4.21 + 0.138 * n : 5.55 + n * 0.113;
  return { n, cols, w, h, end };
}

/** The armoured box rack: gimbal, ribs, side housings, roof and face. */
function rackBody(f: Sculpt, { n, cols, w, h, end }: IRackShape): void {
  plate(f, 'gimbal', steel, 0, 1.22, w * 0.635, h * 0.75, 0.25);
  plate(f, 'turntable', graphite, 0.78, 1.48, w * 0.86, h * 0.91, 0.21, 0.089);
  plate(f, 'box', graphite, 1.18, end - 0.44, w - 0.22, h - 0.18, 0.24, 0.085);
  plate(f, 'rear-rib', blue, 1.28, 1.69, w, h, 0.33, 0.056);
  plate(
    f,
    'front-rib',
    steel,
    end - 1.39,
    end - 0.82,
    w - 0.026,
    h - 0.035,
    0.28,
    0.05,
  );
  const depth = end - 1.62 - 1.23;
  const mid = 1.62 + 0.5 * depth;
  for (const side of [-1, 1]) {
    const panel = f.frame('housing' + side, [side * (w * 0.5 - 0.16), mid, 0], {
      yaw: side * 90,
    });
    // Outer normal points outwards. Die cut panel has a sloping rear corner.
    const outline = (
      [
        [-0.5 * depth + 0.34, -0.37 * h],
        [0.5 * depth - 0.09, -0.37 * h],
        [0.5 * depth, -0.3 * h],
        [0.5 * depth, 0.31 * h],
        [0.5 * depth - 0.15, 0.37 * h],
        [-0.5 * depth + 0.13, 0.37 * h],
        [-0.5 * depth, 0.3 * h],
        [-0.5 * depth, -0.37 * h + 0.37],
      ] as XY[]
    ).map(([x, z]): XY => [side * x, z]);
    panel.panel('skin', blue, outline, -0.118, 0.12, 0.058, 0);
    if (f.close) {
      const k = panel.frame('hatch', [side * depth * 0.101, -0.124, 0]);
      k.panel(
        'lip',
        graphite,
        polygon(depth * 0.54, h * 0.461, 0.126),
        0.022,
        -0.016,
        0.011,
        0,
      );
      k.panel(
        'panel',
        steel,
        polygon(depth * 0.497, h * 0.4, 0.091),
        -0.015,
        -0.037,
        0.009,
        0,
      );
      for (let j = 0; j < 4; j++) {
        const x = side * depth * (j - 1.5) * 0.09;
        k.panel(
          'louvre' + j,
          graphite,
          polygon(0.075, h * 0.28, 0.03).map(
            ([u, v]): XY => [x + u + side * v * 0.26, v],
          ),
          -0.033,
          -0.054,
          0.006,
          0,
        );
      }
    }
  }
  f.block(
    'roof',
    blue,
    [0, mid, h * 0.5 - 0.066],
    [w - 0.83, depth - 0.085, 0.121],
    0.041,
    0.09,
  );
  if (f.close)
    for (const s of [-1, 1])
      f.block(
        'track' + s,
        steel,
        [s * (w * 0.5 - 0.78), mid, h * 0.5 + 0.031],
        [0.135, depth + 0.075, 0.127],
        0.036,
        0.04,
      );
  face(f, n, cols, w - 0.033, h - 0.061, end, false);
}

// ---------------------------------------------------------------------------
// Launcher variants drawn on the same box rack. One opening per missile the
// rating fires; a Thunderbolt fires one large missile.
// ---------------------------------------------------------------------------

const ROWS_HIGH = [0, 1.9, 2.75, 3.3, 3.55, 3.75] as const;

/** A horizontal or slanted bar between two points: a rod at studio detail,
 * a plain lathe on the board. */
function bar(
  f: Sculpt,
  name: string,
  paint: M,
  from: P,
  to: P,
  r: number,
  bevel: number,
): void {
  if (f.close) f.rod(name, paint, from, to, r, bevel, 12);
  else
    f.lathe(
      name,
      paint,
      from,
      to,
      [
        [0, r],
        [1, r],
      ],
      8,
    );
}

/** Multi-missile launcher: a short box between SRM and LRM depth, with the
 * ammunition selector drum across the roof and twin feed chutes. */
function mml(f: Sculpt, { rating }: IModuleOptions): void {
  const n = rating!;
  const cols = n === 7 ? 4 : 3;
  const h = ROWS_HIGH[Math.ceil(n / cols)];
  const w = 3.95,
    end = 4.62 + 0.13 * n;
  rackBody(f, { n, cols, w, h, end });
  const y = 2.05,
    z = h * 0.5 + 0.2;
  bar(f, 'selector', steel, [-w * 0.36, y, z], [w * 0.36, y, z], 0.27, 0.05);
  for (const s of [-1, 1]) {
    bar(
      f,
      'selector-cap' + s,
      blue,
      [s * w * 0.36, y, z],
      [s * w * 0.42, y, z],
      0.33,
      0.04,
    );
    f.block(
      'chute' + s,
      graphite,
      [s * w * 0.27, y + 0.62, z - 0.02],
      [0.36, 1.05, 0.2],
      0.04,
      0.08,
    );
  }
}

/** Medium-range rack: a shallow, wide box of small unguided tubes behind a
 * deep armoured visor. */
function mrm(f: Sculpt, { rating }: IModuleOptions): void {
  const n = rating!;
  const cols = n <= 20 ? 5 : n === 30 ? 6 : 8;
  const rows = Math.ceil(n / cols);
  const w = n <= 10 ? 3.95 : 4.45,
    h = rows === 2 ? 2.3 : rows === 4 ? 3.45 : 3.75;
  const end = 4.05 + 0.035 * n;
  rackBody(f, { n, cols, w, h, end });
  const reach = 0.62,
    y = end + reach * 0.5 - 0.05,
    t = 0.13;
  for (const s of [-1, 1]) {
    f.block(
      'visor-top' + s,
      blue,
      [0, y, s * (h * 0.5 - t * 0.5 + 0.03)],
      [w + 0.04, reach, t],
      0.03,
      0.1,
    );
    f.block(
      'visor-side' + s,
      blue,
      [s * (w * 0.5 - t * 0.5 + 0.03), y, 0],
      [t, reach, h - 0.05],
      0.03,
      0.1,
    );
  }
}

/** One large guided missile: a single wide bore with the warhead in view
 * and a guidance housing on the roof. */
function thunderbolt(f: Sculpt, { rating }: IModuleOptions): void {
  const k = Math.max(0, Math.min(3, rating! / 5 - 1));
  const w = 2.75 + 0.32 * k,
    h = 2.6 + 0.3 * k,
    end = 5.9 + 0.55 * k;
  rackBody(f, { n: 1, cols: 1, w, h, end });
  // The face opening, as `face` and `cells` size it.
  const step = Math.min(w - 0.033 - 0.28, h - 0.061 - 0.28);
  const bore = step * 0.394,
    back = end - step * 0.52;
  f.lathe(
    'warhead',
    blue,
    [0, back + 0.02, 0],
    [0, end + 0.34, 0],
    f.close
      ? [
          [0, bore * 0.8],
          [0.35, bore * 0.79],
          [0.62, bore * 0.6],
          [0.85, bore * 0.3],
          [1, bore * 0.08],
        ]
      : [
          [0, bore * 0.8],
          [0.45, bore * 0.75],
          [1, bore * 0.12],
        ],
    f.close ? 20 : 10,
  );
  shaft(f, 'seeker', glass, end + 0.27, end + 0.37, bore * 0.13, 0.01, 8);
  plate(
    f,
    'guidance',
    steel,
    end - 2.2,
    end - 0.7,
    w * 0.42,
    0.42,
    0.12,
    0.05,
    h * 0.5 + 0.16,
  );
}

/** A hollow round sleeve ahead of a single opening. */
function sleeve(
  f: Sculpt,
  from: number,
  to: number,
  outer: number,
  inner: number,
) {
  f.lathe(
    'sleeve',
    steel,
    [0, from, 0],
    [0, to, 0],
    [
      [0, outer],
      [0.92, outer],
      [1, outer * 0.94],
      [1, inner],
      [0.04, inner],
    ],
    f.close ? 24 : 12,
  );
}

/** NARC beacon launcher: a compact box with one round launch sleeve and
 * the barbed beacon dart in view. */
function narc(f: Sculpt): void {
  const w = 2.45,
    h = 2.25,
    end = 4.25;
  rackBody(f, { n: 1, cols: 1, w, h, end });
  const step = Math.min(w - 0.033 - 0.28, h - 0.061 - 0.28);
  const bore = step * 0.394;
  sleeve(f, end - 0.12, end + 1.05, bore * 1.28, bore * 0.98);
  shaft(f, 'band', blue, end + 0.35, end + 0.6, bore * 1.33, 0.02);
  f.lathe(
    'dart',
    steel,
    [0, end - 0.6, 0],
    [0, end + 0.82, 0],
    [
      [0, bore * 0.42],
      [0.55, bore * 0.42],
      [0.7, bore * 0.6],
      [0.78, bore * 0.3],
      [1, bore * 0.04],
    ],
    f.close ? 16 : 8,
  );
}

/** Advanced tactical missiles: tubes in rows of three in a narrower box,
 * under a sloped armoured hood with guide fins either side of the face. */
function atm(f: Sculpt, { rating }: IModuleOptions): void {
  const n = rating!;
  const rows = Math.ceil(n / 3);
  const w = 3.3,
    h = ROWS_HIGH[Math.min(rows, 4)] - (rows === 4 ? 0.1 : 0),
    end = 4.85 + 0.07 * n;
  rackBody(f, { n, cols: 3, w, h, end });
  const hood = f.frame('hood', [0, end - 0.55, h * 0.5 + 0.06], { pitch: 14 });
  hood.block('plate', blue, [0, 0, 0], [w * 0.92, 1.1, 0.16], 0.04, 0.1);
  for (const s of [-1, 1])
    f.block(
      'fin' + s,
      steel,
      [s * (w * 0.5 + 0.02), end - 0.25, 0],
      [0.1, 0.7, h * 0.72],
      0.02,
      0.06,
    );
}

/** Torpedo racks: a narrower LRM or SRM box with twin ballast pods along
 * its flanks and a sealing frame around the face. */
function torpedo(f: Sculpt, { rating, size }: IModuleOptions): void {
  const n = rating!;
  // Long-range torpedoes come in fives (LRT 5-20), short ones in twos (SRT
  // 2-6). A narrower box leaves room for the pods inside the class width.
  const shape = {
    ...rackShape({ size, rating: n, variant: n % 5 === 0 ? 'lrm' : 'srm' }),
    w: 3.5,
  };
  rackBody(f, shape);
  const { w, h, end } = shape;
  for (const s of [-1, 1]) {
    const pod = f.frame('pod' + s, [s * (w * 0.5 + 0.05), 0, -h * 0.22]);
    pod.lathe(
      'hull',
      steel,
      [0, 1.3, 0],
      [0, end - 0.25, 0],
      f.close
        ? [
            [0, 0.06],
            [0.05, 0.19],
            [0.12, 0.22],
            [0.86, 0.22],
            [0.95, 0.17],
            [1, 0.05],
          ]
        : [
            [0, 0.1],
            [0.1, 0.22],
            [0.9, 0.22],
            [1, 0.08],
          ],
      f.close ? 12 : 8,
    );
  }
  // An open sealing frame around the face; the tubes stay in view.
  for (const s of [-1, 1]) {
    f.block(
      'seal-top' + s,
      blue,
      [0, end - 0.02, s * (h * 0.5 - 0.02)],
      [w + 0.03, 0.16, 0.1],
      0.02,
      0.05,
    );
    f.block(
      'seal-side' + s,
      blue,
      [s * (w * 0.5 - 0.02), end - 0.02, 0],
      [0.1, 0.16, h - 0.05],
      0.02,
      0.05,
    );
  }
}

/** Extended-range LRM: the LRM box stretched for its long tubes, with two
 * painted booster bands around the body. */
function extended(f: Sculpt, { rating, size }: IModuleOptions): void {
  const base = rackShape({ size, rating, variant: 'lrm' });
  const end = base.end + 1.3;
  rackBody(f, { ...base, end });
  for (const [i, y] of [2.25, end - 2.45].entries())
    plate(
      f,
      'booster' + i,
      blue,
      y,
      y + 0.32,
      base.w + 0.05,
      base.h + 0.05,
      0.34,
      0.03,
    );
}

/** Mech mortar: a short box of wide tubes, one per shell in a salvo, on a
 * spade base with elevation arcs either side. */
export function mortar(f: Sculpt, { rating }: IModuleOptions): void {
  const n = rating ?? 1;
  const cols = Math.min(n, 2),
    w = 3.1,
    h = n > 2 ? 2.9 : 1.8,
    end = 3.75;
  rackBody(f, { n, cols, w, h, end });
  plate(f, 'spade', steel, 0.3, 2.9, 3.3, 0.24, 0.08, 0.04, -h * 0.5 - 0.1);
  for (const s of [-1, 1])
    f.block(
      'arc' + s,
      blue,
      [s * (w * 0.5 + 0.07), 2.3, 0],
      [0.13, 1.5, h * 0.78],
      0.03,
      0.35,
    );
}

/** Vehicular grenade launcher: one short wide tube on a squat box with an
 * ammunition hopper on top. */
export function grenade(f: Sculpt): void {
  const w = 2.1,
    h = 1.8,
    end = 3.55;
  rackBody(f, { n: 1, cols: 1, w, h, end });
  const step = Math.min(w - 0.033 - 0.28, h - 0.061 - 0.28);
  const bore = step * 0.394;
  sleeve(f, end - 0.1, end + 0.55, bore * 1.3, bore * 0.98);
  f.block(
    'hopper',
    steel,
    [0, 1.9, h * 0.5 + 0.3],
    [1.2, 1.1, 0.55],
    0.05,
    0.15,
  );
}

const LAUNCHERS: Readonly<
  Record<string, (f: Sculpt, options: IModuleOptions) => void>
> = { mml, mrm, thunderbolt, narc, atm, torpedo, extended };
