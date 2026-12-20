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

import { plate, polygon, screw, type IModuleOptions } from './guns';
import { LAUNCHERS } from './rackVariants';
export { grenade, mortar } from './rackVariants';

const { Armor: blue, Frame: graphite, Weapon: steel } = M;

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
  minimumDepth = 0,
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
    Math.min(shoulder - 0.33, front - minimumDepth),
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
export function rackBody(f: Sculpt, { n, cols, w, h, end }: IRackShape): void {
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
