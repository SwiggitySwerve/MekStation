/**
 * Offline picture of a source print's connected shells, for agents that must
 * name the baked weapon before removing it. Every shell keeps one colour and
 * its ordinal in every view, the legend and the JSON table. The raw print is
 * flat shaded here on purpose: this shows topology, not the painted game look.
 * @spec openspec/changes/render-battle-miniatures/specs/unit-sprite-system/spec.md
 */
import sharp from 'sharp';

import type { IModelTreatment } from '../convert';

import { connectedVertices } from '../articulation';
import { uprightDegrees } from '../convert';

export type Triple = readonly [number, number, number];

export interface ISourceShell {
  /** Ordinal in first-triangle order. Equals the shell's index. */
  readonly id: number;
  /** Member triangle indices, or only their count. */
  readonly triangles: ArrayLike<number> | number;
  readonly lo: Triple;
  readonly hi: Triple;
}

export interface IShellSource {
  readonly modelId?: string;
  readonly sha256?: string;
  readonly positions: Float32Array;
  readonly indices: Uint32Array;
  readonly shells: readonly ISourceShell[];
}

export enum ShellView {
  Front = 'front',
  Back = 'back',
  Left = 'left',
  Right = 'right',
  Top = 'top',
  FrontRight = 'front-right',
  FrontLeft = 'front-left',
}

export interface IShellViewSpec {
  readonly view: ShellView;
  readonly label: string;
  /** Viewer direction around the upright model, degrees clockwise from its front. */
  readonly azimuth: number;
  /** Degrees above the horizon. */
  readonly elevation: number;
}

/** Orthographic views in the model's own frame: forward +Y, right +X, up +Z. */
export const SHELL_VIEWS: readonly IShellViewSpec[] = [
  { view: ShellView.Front, label: 'Front', azimuth: 0, elevation: 0 },
  { view: ShellView.Back, label: 'Back', azimuth: 180, elevation: 0 },
  {
    view: ShellView.Left,
    label: "Left (model's left)",
    azimuth: 270,
    elevation: 0,
  },
  {
    view: ShellView.Right,
    label: "Right (model's right)",
    azimuth: 90,
    elevation: 0,
  },
  {
    view: ShellView.Top,
    label: 'Top (front at bottom)',
    azimuth: 0,
    elevation: 90,
  },
  {
    view: ShellView.FrontRight,
    label: 'Three-quarter front right',
    azimuth: 40,
    elevation: 25,
  },
  {
    view: ShellView.FrontLeft,
    label: 'Three-quarter front left',
    azimuth: 320,
    elevation: 25,
  },
];

export interface IShellSheetOptions {
  readonly title?: string;
  /** Source direction of the model's front, as in the recipe treatment. */
  readonly forward?: IModelTreatment['forward'];
  readonly yaw?: number;
  /** Shells below this many triangles are not drawn but stay in the table. */
  readonly minTriangles?: number;
  /** Draw these shells in colour and the rest in grey. */
  readonly highlight?: readonly number[];
  /** Frame every view on these shells or on a source-space box. Only shells
   * whose bounds touch the padded region are drawn. */
  readonly zoom?: {
    readonly shells?: readonly number[];
    readonly box?: { readonly lo: Triple; readonly hi: Triple };
  };
  /** Sheet width in pixels, at least 1600. */
  readonly width?: number;
}

export interface ILabelBox {
  readonly id: number;
  /** Anchor on a visible pixel of the shell, in sheet pixels. */
  readonly anchor: readonly [number, number];
  readonly box: readonly [x: number, y: number, w: number, h: number];
}

export interface IShellViewRecord {
  readonly view: ShellView;
  readonly label: string;
  readonly azimuth: number;
  readonly elevation: number;
  readonly cell: readonly [x: number, y: number, w: number, h: number];
  /** Sheet pixels per source unit. */
  readonly density: number;
  readonly labels: readonly ILabelBox[];
}

export interface IShellRecord {
  readonly id: number;
  readonly triangles: number;
  readonly lo: Triple;
  readonly hi: Triple;
  /** Area-weighted centroid of the shell's surface, source units. */
  readonly centroid: Triple;
  /** Positive for outward winding, source units cubed. */
  readonly signedVolume: number;
  /** Other shells whose bounding boxes overlap or touch this one. */
  readonly touches: readonly number[];
  readonly colour: string;
  readonly hidden: boolean;
  readonly highlighted: boolean;
  readonly visibleIn: readonly ShellView[];
}

export interface IShellTable {
  readonly modelId?: string;
  readonly sha256?: string;
  readonly triangles: number;
  readonly forward: IModelTreatment['forward'];
  readonly yaw: number;
  readonly minTriangles: number;
  readonly zoom?: { readonly lo: Triple; readonly hi: Triple };
  readonly sheet: { readonly width: number; readonly height: number };
  readonly views: readonly IShellViewRecord[];
  readonly shells: readonly IShellRecord[];
}

// ---------------------------------------------------------------------------
// Sheet composition shared with the review sheet
// ---------------------------------------------------------------------------

export const SHEET_FONT = "'Segoe UI', 'DejaVu Sans', Arial, sans-serif";
export const SHEET_INK = {
  page: [14, 20, 28] as Triple,
  panel: [24, 33, 44] as Triple,
  text: '#e6eef6',
  muted: '#9fb2c4',
  accent: '#63cddf',
};

export const escapeXml = (s: string): string =>
  s.replace(
    /[<>&'"]/g,
    (c) =>
      ({
        '<': '&lt;',
        '>': '&gt;',
        '&': '&amp;',
        "'": '&apos;',
        '"': '&quot;',
      })[c]!,
  );

export const hex = ([r, g, b]: Triple): string =>
  '#' +
  [r, g, b]
    .map((v) =>
      Math.round(Math.max(0, Math.min(255, v)))
        .toString(16)
        .padStart(2, '0'),
    )
    .join('');

export function svgText(
  x: number,
  y: number,
  text: string,
  size: number,
  colour: string,
  options: { bold?: boolean; anchor?: 'start' | 'middle' | 'end' } = {},
): string {
  return (
    `<text x="${x}" y="${y}" font-family="${SHEET_FONT}" font-size="${size}"` +
    (options.bold ? ' font-weight="700"' : '') +
    (options.anchor ? ` text-anchor="${options.anchor}"` : '') +
    ` fill="${colour}">${escapeXml(text)}</text>`
  );
}

/** RGBA page drawn in memory, then one SVG overlay for text and lines. */
export class SheetCanvas {
  readonly rgba: Uint8Array;
  constructor(
    readonly width: number,
    readonly height: number,
    background: Triple,
  ) {
    this.rgba = new Uint8Array(width * height * 4);
    this.fill(0, 0, width, height, background);
  }

  fill(x: number, y: number, w: number, h: number, [r, g, b]: Triple): void {
    const x0 = Math.max(0, Math.round(x)),
      y0 = Math.max(0, Math.round(y));
    const x1 = Math.min(this.width, Math.round(x + w)),
      y1 = Math.min(this.height, Math.round(y + h));
    for (let row = y0; row < y1; row++)
      for (let col = x0; col < x1; col++) {
        const j = 4 * (row * this.width + col);
        this.rgba[j] = r;
        this.rgba[j + 1] = g;
        this.rgba[j + 2] = b;
        this.rgba[j + 3] = 255;
      }
  }

  /** Alpha-over a straight-alpha RGBA image, clipped to an optional rect. */
  blit(
    src: Uint8Array | Uint8ClampedArray,
    w: number,
    h: number,
    x: number,
    y: number,
    clip?: readonly [number, number, number, number],
  ): void {
    const cx0 = Math.max(0, clip ? clip[0] : 0),
      cy0 = Math.max(0, clip ? clip[1] : 0);
    const cx1 = Math.min(this.width, clip ? clip[0] + clip[2] : this.width);
    const cy1 = Math.min(this.height, clip ? clip[1] + clip[3] : this.height);
    for (let row = 0; row < h; row++) {
      const ty = y + row;
      if (ty < cy0 || ty >= cy1) continue;
      for (let col = 0; col < w; col++) {
        const tx = x + col;
        if (tx < cx0 || tx >= cx1) continue;
        const s = 4 * (row * w + col);
        const a = src[s + 3] / 255;
        if (!a) continue;
        const d = 4 * (ty * this.width + tx);
        for (let k = 0; k < 3; k++)
          this.rgba[d + k] = Math.round(
            src[s + k] * a + this.rgba[d + k] * (1 - a),
          );
        this.rgba[d + 3] = 255;
      }
    }
  }

  private svg(body: string): Buffer {
    return Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="${this.width}" height="${this.height}">` +
        body +
        '</svg>',
    );
  }

  /** Draw vector art beneath later blits, such as grounds and hex tiles. */
  async underlay(body: string): Promise<void> {
    const art = await sharp(this.svg(body)).ensureAlpha().raw().toBuffer();
    this.blit(art, this.width, this.height, 0, 0);
  }

  async png(overlay: string): Promise<Buffer> {
    return sharp(this.rgba, {
      raw: { width: this.width, height: this.height, channels: 4 },
    })
      .composite([{ input: this.svg(overlay), top: 0, left: 0 }])
      .png({ compressionLevel: 6 })
      .toBuffer();
  }
}

/** Resample a straight-alpha RGBA image by a scale factor. */
export async function resizeRgba(
  rgba: Uint8Array | Uint8ClampedArray,
  width: number,
  height: number,
  factor: number,
): Promise<{ data: Uint8Array; width: number; height: number }> {
  const w = Math.max(1, Math.round(width * factor)),
    h = Math.max(1, Math.round(height * factor));
  if (w === width && h === height)
    return { data: Uint8Array.from(rgba), width, height };
  const data = await sharp(rgba, { raw: { width, height, channels: 4 } })
    .resize(w, h, { fit: 'fill', kernel: 'lanczos3' })
    .raw()
    .toBuffer();
  return { data, width: w, height: h };
}

// ---------------------------------------------------------------------------
// Shell identity
// ---------------------------------------------------------------------------

function hsl(h: number, s: number, l: number): Triple {
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;
  const [r, g, b] =
    h < 60
      ? [c, x, 0]
      : h < 120
        ? [x, c, 0]
        : h < 180
          ? [0, c, x]
          : h < 240
            ? [0, x, c]
            : h < 300
              ? [x, 0, c]
              : [c, 0, x];
  return [
    Math.round((r + m) * 255),
    Math.round((g + m) * 255),
    Math.round((b + m) * 255),
  ];
}

/** Golden-angle hues with three lightness tiers. Depends only on the ordinal. */
export function shellColour(id: number): Triple {
  const hue = (id * 137.508 + 18) % 360;
  return hsl(hue, 0.78, [0.56, 0.42, 0.7][id % 3]);
}

const GREY: Triple = [128, 136, 146];
const luminance = ([r, g, b]: Triple) =>
  (0.299 * r + 0.587 * g + 0.114 * b) / 255;

/** One shell index per triangle, validated against the caller's table. */
export function shellOfTriangles(source: IShellSource): Int32Array {
  const { positions, indices, shells } = source;
  const count = indices.length / 3;
  if (!Number.isInteger(count) || !count)
    throw Error('Shell source has no triangles');
  if (!shells.length) throw Error('Shell source lists no shells');
  for (let i = 0; i < indices.length; i++)
    if (indices[i] * 3 + 2 >= positions.length)
      throw Error('Shell source index out of range');
  const owner = new Int32Array(count).fill(-1);
  shells.forEach((s, n) => {
    if (s.id !== n)
      throw Error(`Shell ${n} has id ${s.id}; ids must be ordinals`);
  });
  if (shells.every((s) => typeof s.triangles !== 'number')) {
    for (const s of shells)
      for (const t of Array.from(s.triangles as ArrayLike<number>)) {
        if (!Number.isInteger(t) || t < 0 || t >= count || owner[t] !== -1)
          throw Error(
            `Shell ${s.id} lists triangle ${t} twice or out of range`,
          );
        owner[t] = s.id;
      }
    if (owner.includes(-1))
      throw Error('Shell table leaves triangles without a shell');
  } else {
    const root = connectedVertices(positions.length / 3, indices, () => true);
    const ids = new Map<number, number>();
    for (let t = 0; t < count; t++) {
      const r = root(indices[3 * t]);
      let id = ids.get(r);
      if (id === undefined) ids.set(r, (id = ids.size));
      owner[t] = id;
    }
    if (ids.size !== shells.length)
      throw Error(
        `Shell table lists ${shells.length} shells; the mesh has ${ids.size}`,
      );
    const sizes = new Array<number>(shells.length).fill(0);
    for (const id of owner) sizes[id]++;
    shells.forEach((s) => {
      const n =
        typeof s.triangles === 'number' ? s.triangles : s.triangles.length;
      if (n !== sizes[s.id])
        throw Error(
          `Shell ${s.id} lists ${n} triangles; the mesh has ${sizes[s.id]}`,
        );
    });
  }
  const lo = shells.map(() => [Infinity, Infinity, Infinity]);
  const hi = shells.map(() => [-Infinity, -Infinity, -Infinity]);
  for (let t = 0; t < count; t++)
    for (let k = 0; k < 3; k++)
      for (let a = 0; a < 3; a++) {
        const v = positions[3 * indices[3 * t + k] + a];
        lo[owner[t]][a] = Math.min(lo[owner[t]][a], v);
        hi[owner[t]][a] = Math.max(hi[owner[t]][a], v);
      }
  for (const s of shells)
    for (let a = 0; a < 3; a++) {
      const tol =
        1e-4 * Math.max(1, Math.abs(lo[s.id][a]), Math.abs(hi[s.id][a]));
      if (
        Math.abs(s.lo[a] - lo[s.id][a]) > tol ||
        Math.abs(s.hi[a] - hi[s.id][a]) > tol
      )
        throw Error(`Shell ${s.id} bounds do not match the mesh`);
    }
  return owner;
}

function measureShells(source: IShellSource, owner: Int32Array) {
  const { positions: p, indices } = source;
  const n = source.shells.length;
  const area = new Float64Array(n),
    sum = new Float64Array(3 * n),
    volume = new Float64Array(n);
  for (let t = 0; t < owner.length; t++) {
    const a = 3 * indices[3 * t],
      b = 3 * indices[3 * t + 1],
      c = 3 * indices[3 * t + 2];
    const ux = p[b] - p[a],
      uy = p[b + 1] - p[a + 1],
      uz = p[b + 2] - p[a + 2];
    const vx = p[c] - p[a],
      vy = p[c + 1] - p[a + 1],
      vz = p[c + 2] - p[a + 2];
    const cx = uy * vz - uz * vy,
      cy = uz * vx - ux * vz,
      cz = ux * vy - uy * vx;
    const s = owner[t];
    const w = Math.hypot(cx, cy, cz) / 2;
    area[s] += w;
    for (let k = 0; k < 3; k++)
      sum[3 * s + k] += (w * (p[a + k] + p[b + k] + p[c + k])) / 3;
    volume[s] +=
      (p[a] * (p[b + 1] * p[c + 2] - p[b + 2] * p[c + 1]) -
        p[a + 1] * (p[b] * p[c + 2] - p[b + 2] * p[c]) +
        p[a + 2] * (p[b] * p[c + 1] - p[b + 1] * p[c])) /
      6;
  }
  return { area, sum, volume };
}

const round = (v: number, digits = 4) => {
  const f = 10 ** digits;
  const r = Math.round(v * f) / f;
  return Object.is(r, -0) ? 0 : r;
};
const roundTriple = (v: ArrayLike<number>): Triple => [
  round(v[0]),
  round(v[1]),
  round(v[2]),
];

// ---------------------------------------------------------------------------
// Label placement
// ---------------------------------------------------------------------------

export interface ILabelFrame {
  /** Figure rectangle; label columns sit outside its left and right edges. */
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly bottom: number;
  /** Sub-columns per side. */
  readonly columns: number;
}

export const LABEL = { width: 34, height: 19, pitch: 21, gutter: 42 };

/** Capacity of one sub-column for a figure of this height. */
export const labelCapacity = (frame: ILabelFrame): number =>
  Math.floor((frame.bottom - frame.top) / LABEL.pitch);

/** Pack labels in columns beside the figure. Overlapping groups merge and
 * centre on their anchors, so boxes never overlap within a column. */
export function placeLabels(
  anchors: readonly { id: number; x: number; y: number }[],
  frame: ILabelFrame,
): ILabelBox[] {
  const cap = labelCapacity(frame);
  const total = 2 * frame.columns * cap;
  if (anchors.length > total)
    throw Error(`${anchors.length} labels exceed ${total} label slots`);
  const centre = (frame.left + frame.right) / 2;
  const sorted = [...anchors].sort((a, b) => a.x - b.x || a.id - b.id);
  let split = sorted.findIndex((a) => a.x >= centre);
  if (split < 0) split = sorted.length;
  const limit = frame.columns * cap;
  split = Math.min(Math.max(split, sorted.length - limit), limit);
  const sides = [sorted.slice(0, split), sorted.slice(split)];
  const out: ILabelBox[] = [];
  sides.forEach((items, side) => {
    const byY = [...items].sort((a, b) => a.y - b.y || a.id - b.id);
    for (let column = 0; column < frame.columns; column++) {
      const members = byY.filter((_, i) => i % frame.columns === column);
      const ys = packColumn(
        members.map((m) => m.y - LABEL.height / 2),
        frame.top,
        frame.bottom,
      );
      const x =
        side === 0
          ? frame.left -
            LABEL.gutter * (column + 1) +
            (LABEL.gutter - LABEL.width) / 2
          : frame.right +
            LABEL.gutter * column +
            (LABEL.gutter - LABEL.width) / 2;
      members.forEach((m, i) =>
        out.push({
          id: m.id,
          anchor: [m.x, m.y],
          box: [Math.round(x), Math.round(ys[i]), LABEL.width, LABEL.height],
        }),
      );
    }
  });
  return out.sort((a, b) => a.id - b.id);
}

function packColumn(desired: readonly number[], top: number, bottom: number) {
  const pitch = LABEL.pitch;
  const lowest = bottom - LABEL.height;
  type Group = { first: number; count: number; y: number };
  const place = (first: number, count: number): Group => {
    let mean = 0;
    for (let i = first; i < first + count; i++) mean += desired[i];
    mean /= count;
    const y = mean - ((count - 1) * pitch) / 2;
    return {
      first,
      count,
      y: Math.max(top, Math.min(y, lowest - (count - 1) * pitch)),
    };
  };
  let groups = desired.map((_, i) => place(i, 1));
  for (let merged = true; merged; ) {
    merged = false;
    for (let i = 1; i < groups.length; i++) {
      const a = groups[i - 1],
        b = groups[i];
      if (a.y + a.count * pitch > b.y + 1e-9) {
        groups = [
          ...groups.slice(0, i - 1),
          place(a.first, a.count + b.count),
          ...groups.slice(i + 1),
        ];
        merged = true;
        break;
      }
    }
  }
  return groups.flatMap((g) =>
    Array.from({ length: g.count }, (_, k) => g.y + k * pitch),
  );
}

/** True when two label boxes share any pixel. */
export const boxesOverlap = (
  [ax, ay, aw, ah]: ILabelBox['box'],
  [bx, by, bw, bh]: ILabelBox['box'],
): boolean => ax < bx + bw && bx < ax + aw && ay < by + bh && by < ay + ah;

// ---------------------------------------------------------------------------
// Views
// ---------------------------------------------------------------------------

interface IViewBasis {
  readonly right: Triple;
  readonly down: Triple;
  readonly toward: Triple;
}

/** Source-space screen axes for one view after the recipe's upright turn. */
function viewBasis(
  spec: IShellViewSpec,
  forward: IModelTreatment['forward'],
  yaw: number,
): IViewBasis {
  const turn = (uprightDegrees({ forward, yaw }) * Math.PI) / 180;
  // Model vector -> source vector is the inverse of the upright rotation.
  const toSource = (x: number, y: number, z: number): Triple => [
    Math.cos(turn) * x + Math.sin(turn) * y,
    -Math.sin(turn) * x + Math.cos(turn) * y,
    z,
  ];
  const az = (spec.azimuth * Math.PI) / 180,
    el = (spec.elevation * Math.PI) / 180;
  const d: Triple = [Math.sin(az), Math.cos(az), 0];
  const right: Triple = [-d[1], d[0], 0];
  const toward: Triple = [
    d[0] * Math.cos(el),
    d[1] * Math.cos(el),
    Math.sin(el),
  ];
  // Screen down = right x toward: model up reads up, a top view puts the front low.
  const down: Triple = [
    right[1] * toward[2] - right[2] * toward[1],
    right[2] * toward[0] - right[0] * toward[2],
    right[0] * toward[1] - right[1] * toward[0],
  ];
  return {
    right: toSource(...right),
    down: toSource(...down),
    toward: toSource(...toward),
  };
}

const dot3 = (a: Triple, x: number, y: number, z: number) =>
  a[0] * x + a[1] * y + a[2] * z;

interface IRaster {
  readonly shell: Int32Array;
  readonly shade: Float32Array;
}

/** Viewport-clipped z-buffer of flat-shaded, two-sided triangles. */
function rasterView(
  source: IShellSource,
  owner: Int32Array,
  drawn: Uint8Array,
  basis: IViewBasis,
  density: number,
  ox: number,
  oy: number,
  w: number,
  h: number,
): IRaster {
  const { positions: p, indices } = source;
  const vertices = p.length / 3;
  const sx = new Float32Array(vertices),
    sy = new Float32Array(vertices),
    sz = new Float32Array(vertices);
  for (let v = 0; v < vertices; v++) {
    const x = p[3 * v],
      y = p[3 * v + 1],
      z = p[3 * v + 2];
    sx[v] = ox + dot3(basis.right, x, y, z) * density;
    sy[v] = oy + dot3(basis.down, x, y, z) * density;
    sz[v] = dot3(basis.toward, x, y, z);
  }
  const depth = new Float32Array(w * h).fill(-Infinity);
  const shell = new Int32Array(w * h).fill(-1);
  const shade = new Float32Array(w * h);
  const light = (() => {
    const l: Triple = [
      0.75 * basis.toward[0] - 0.45 * basis.down[0] - 0.35 * basis.right[0],
      0.75 * basis.toward[1] - 0.45 * basis.down[1] - 0.35 * basis.right[1],
      0.75 * basis.toward[2] - 0.45 * basis.down[2] - 0.35 * basis.right[2],
    ];
    const n = Math.hypot(...l);
    return [l[0] / n, l[1] / n, l[2] / n] as Triple;
  })();
  for (let t = 0; t < owner.length; t++) {
    if (!drawn[owner[t]]) continue;
    const a = indices[3 * t],
      b = indices[3 * t + 1],
      c = indices[3 * t + 2];
    const minX = Math.max(0, Math.floor(Math.min(sx[a], sx[b], sx[c])));
    const maxX = Math.min(w - 1, Math.ceil(Math.max(sx[a], sx[b], sx[c])));
    const minY = Math.max(0, Math.floor(Math.min(sy[a], sy[b], sy[c])));
    const maxY = Math.min(h - 1, Math.ceil(Math.max(sy[a], sy[b], sy[c])));
    if (minX > maxX || minY > maxY) continue;
    const area =
      (sx[b] - sx[a]) * (sy[c] - sy[a]) - (sx[c] - sx[a]) * (sy[b] - sy[a]);
    if (Math.abs(area) < 1e-12) continue;
    // Face normal in source space, turned toward the viewer.
    const ux = p[3 * b] - p[3 * a],
      uy = p[3 * b + 1] - p[3 * a + 1],
      uz = p[3 * b + 2] - p[3 * a + 2];
    const vx = p[3 * c] - p[3 * a],
      vy = p[3 * c + 1] - p[3 * a + 1],
      vz = p[3 * c + 2] - p[3 * a + 2];
    let nx = uy * vz - uz * vy,
      ny = uz * vx - ux * vz,
      nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz) || 1;
    const facing = dot3(basis.toward, nx, ny, nz) < 0 ? -1 : 1;
    nx = (nx * facing) / len;
    ny = (ny * facing) / len;
    nz = (nz * facing) / len;
    const lambert = Math.max(0, light[0] * nx + light[1] * ny + light[2] * nz);
    const toward = Math.max(0, dot3(basis.toward, nx, ny, nz));
    const value = 0.3 + 0.55 * lambert + 0.2 * toward;
    const inv = 1 / area;
    for (let y = minY; y <= maxY; y++) {
      const py = y + 0.5;
      for (let x = minX; x <= maxX; x++) {
        const px = x + 0.5;
        const w0 =
          ((sx[b] - px) * (sy[c] - py) - (sx[c] - px) * (sy[b] - py)) * inv;
        const w1 =
          ((sx[c] - px) * (sy[a] - py) - (sx[a] - px) * (sy[c] - py)) * inv;
        const w2 = 1 - w0 - w1;
        if (w0 < -1e-7 || w1 < -1e-7 || w2 < -1e-7) continue;
        const z = w0 * sz[a] + w1 * sz[b] + w2 * sz[c];
        const i = y * w + x;
        if (z <= depth[i]) continue;
        depth[i] = z;
        shell[i] = owner[t];
        shade[i] = value;
      }
    }
  }
  return { shell, shade };
}

/** Shell colour times flat shade, with a dark line wherever the shell changes. */
function paintRaster(
  canvas: SheetCanvas,
  raster: IRaster,
  left: number,
  top: number,
  w: number,
  h: number,
  highlight: ReadonlySet<number>,
) {
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x,
        s = raster.shell[i];
      if (s < 0) continue;
      const colour =
        highlight.size && !highlight.has(s) ? GREY : shellColour(s);
      const edge =
        (x + 1 < w && raster.shell[i + 1] !== s) ||
        (x > 0 && raster.shell[i - 1] !== s) ||
        (y + 1 < h && raster.shell[i + w] !== s) ||
        (y > 0 && raster.shell[i - w] !== s);
      const k = raster.shade[i] * (edge ? 0.45 : 1);
      const j = 4 * ((top + y) * canvas.width + left + x);
      canvas.rgba[j] = colour[0] * k;
      canvas.rgba[j + 1] = colour[1] * k;
      canvas.rgba[j + 2] = colour[2] * k;
      canvas.rgba[j + 3] = 255;
    }
}

/** Prefer an interior pixel nearest the visible centre of each shell. */
function anchorsOf(raster: IRaster, w: number, h: number) {
  const { shell } = raster;
  const stats = new Map<number, { n: number; x: number; y: number }>();
  for (let i = 0; i < shell.length; i++) {
    const s = shell[i];
    if (s < 0) continue;
    const e = stats.get(s) ?? { n: 0, x: 0, y: 0 };
    e.n++;
    e.x += i % w;
    e.y += Math.floor(i / w);
    stats.set(s, e);
  }
  const best = new Map<
    number,
    { d: number; x: number; y: number; inner: boolean }
  >();
  for (let i = 0; i < shell.length; i++) {
    const s = shell[i];
    if (s < 0) continue;
    const x = i % w,
      y = Math.floor(i / w);
    const inner =
      x > 0 &&
      y > 0 &&
      x < w - 1 &&
      y < h - 1 &&
      shell[i - 1] === s &&
      shell[i + 1] === s &&
      shell[i - w] === s &&
      shell[i + w] === s;
    const e = stats.get(s)!;
    const d = (x - e.x / e.n) ** 2 + (y - e.y / e.n) ** 2;
    const prev = best.get(s);
    if (!prev || (inner && !prev.inner) || (inner === prev.inner && d < prev.d))
      best.set(s, { d, x, y, inner });
  }
  return [...best.entries()]
    .map(([id, b]) => ({
      id,
      x: b.x + 0.5,
      y: b.y + 0.5,
      pixels: stats.get(id)!.n,
    }))
    .sort((a, b) => a.id - b.id);
}

function boxCorners(lo: Triple, hi: Triple): Triple[] {
  const out: Triple[] = [];
  for (let k = 0; k < 8; k++)
    out.push([
      k & 1 ? hi[0] : lo[0],
      k & 2 ? hi[1] : lo[1],
      k & 4 ? hi[2] : lo[2],
    ]);
  return out;
}

// ---------------------------------------------------------------------------
// Sheet
// ---------------------------------------------------------------------------

const GRID = { columns: 4, header: 64, title: 30, pad: 10, cellHeight: 720 };

export interface IShellSheet {
  readonly png: Buffer;
  readonly table: IShellTable;
}

export async function renderShellSheet(
  source: IShellSource,
  options: IShellSheetOptions = {},
): Promise<IShellSheet> {
  const width = options.width ?? 1920;
  if (!Number.isFinite(width) || width < 1600)
    throw Error('Shell sheets are at least 1600 px wide');
  const forward = options.forward ?? '+y';
  const yaw = options.yaw ?? 0;
  const minTriangles = options.minTriangles ?? 0;
  const owner = shellOfTriangles(source);
  const shells = source.shells;
  const counts = new Array<number>(shells.length).fill(0);
  for (const id of owner) counts[id]++;
  const highlight = new Set(options.highlight ?? []);
  for (const id of [...highlight, ...(options.zoom?.shells ?? [])])
    if (!Number.isInteger(id) || id < 0 || id >= shells.length)
      throw Error('Unknown shell ' + id);

  // Zoom region in source space, padded by a tenth of its largest side.
  let zoom: { lo: Triple; hi: Triple } | undefined;
  if (options.zoom?.box) zoom = options.zoom.box;
  else if (options.zoom?.shells?.length) {
    const lo = [Infinity, Infinity, Infinity],
      hi = [-Infinity, -Infinity, -Infinity];
    for (const id of options.zoom.shells)
      for (let a = 0; a < 3; a++) {
        lo[a] = Math.min(lo[a], shells[id].lo[a]);
        hi[a] = Math.max(hi[a], shells[id].hi[a]);
      }
    zoom = { lo: lo as unknown as Triple, hi: hi as unknown as Triple };
  }
  if (zoom) {
    const pad = 0.1 * Math.max(...zoom.hi.map((v, a) => v - zoom!.lo[a]), 1e-6);
    zoom = {
      lo: zoom.lo.map((v) => v - pad) as unknown as Triple,
      hi: zoom.hi.map((v) => v + pad) as unknown as Triple,
    };
  }
  const touchesZoom = (s: ISourceShell) =>
    !zoom || s.lo.every((v, a) => v <= zoom!.hi[a] && s.hi[a] >= zoom!.lo[a]);
  const drawn = new Uint8Array(shells.length);
  shells.forEach((s) => {
    drawn[s.id] = counts[s.id] >= minTriangles && touchesZoom(s) ? 1 : 0;
  });
  if (!drawn.includes(1)) throw Error('No shell is left to draw');

  // Grid: seven views and the legend.
  const cellW = Math.floor(width / GRID.columns);
  const legendRows = Math.ceil(shells.length / 4);
  const legendFits =
    GRID.title + GRID.pad + legendRows * LABEL.pitch <= GRID.cellHeight;
  const legendBand = legendFits
    ? 0
    : GRID.title + GRID.pad * 2 + Math.ceil(shells.length / 12) * LABEL.pitch;
  const rows = Math.ceil((SHELL_VIEWS.length + 1) / GRID.columns);
  const height = GRID.header + rows * GRID.cellHeight + legendBand;
  const canvas = new SheetCanvas(width, height, SHEET_INK.page);
  let svg = '';

  const figureTop = GRID.title + GRID.pad;
  const figureH = GRID.cellHeight - figureTop - GRID.pad * 2;

  const visibleIn = shells.map(() => [] as ShellView[]);
  const views: IShellViewRecord[] = [];
  for (const [n, spec] of SHELL_VIEWS.entries()) {
    const cx = (n % GRID.columns) * cellW,
      cy = GRID.header + Math.floor(n / GRID.columns) * GRID.cellHeight;
    canvas.fill(
      cx + 3,
      cy + 3,
      cellW - 6,
      GRID.cellHeight - 6,
      SHEET_INK.panel,
    );
    svg += svgText(cx + 12, cy + 24, spec.label, 17, SHEET_INK.text, {
      bold: true,
    });
    const basis = viewBasis(spec, forward, yaw);
    // Frame on the drawn shells, or on the zoom box.
    let a0 = Infinity,
      a1 = -Infinity,
      b0 = Infinity,
      b1 = -Infinity;
    const grow = ([x, y, z]: Triple) => {
      const a = dot3(basis.right, x, y, z),
        b = dot3(basis.down, x, y, z);
      a0 = Math.min(a0, a);
      a1 = Math.max(a1, a);
      b0 = Math.min(b0, b);
      b1 = Math.max(b1, b);
    };
    if (zoom) boxCorners(zoom.lo, zoom.hi).forEach(grow);
    else
      for (const s of shells)
        if (drawn[s.id]) boxCorners(s.lo, s.hi).forEach(grow);
    // Corners of bounding boxes overstate a rotated view; tighten on vertices.
    if (!zoom) {
      a0 = b0 = Infinity;
      a1 = b1 = -Infinity;
      const p = source.positions;
      for (let t = 0; t < owner.length; t++) {
        if (!drawn[owner[t]]) continue;
        for (let k = 0; k < 3; k++) {
          const v = 3 * source.indices[3 * t + k];
          grow([p[v], p[v + 1], p[v + 2]]);
        }
      }
    }
    // Add label sub-columns only when this view shows more shells than fit.
    let columns = 1;
    for (;;) {
      const frame: ILabelFrame = {
        left: cx + GRID.pad + columns * LABEL.gutter,
        right: cx + cellW - GRID.pad - columns * LABEL.gutter,
        top: cy + figureTop,
        bottom: cy + figureTop + figureH,
        columns,
      };
      const vw = frame.right - frame.left,
        vh = figureH;
      const density = Math.min(
        (vw - 2 * GRID.pad) / Math.max(a1 - a0, 1e-9),
        (vh - 2 * GRID.pad) / Math.max(b1 - b0, 1e-9),
      );
      const ox = vw / 2 - ((a0 + a1) / 2) * density,
        oy = vh / 2 - ((b0 + b1) / 2) * density;
      const raster = rasterView(
        source,
        owner,
        drawn,
        basis,
        density,
        ox,
        oy,
        vw,
        vh,
      );
      const anchors = anchorsOf(raster, vw, vh).map((a) => ({
        id: a.id,
        x: frame.left + a.x,
        y: frame.top + a.y,
      }));
      if (anchors.length > 2 * columns * labelCapacity(frame)) {
        columns++;
        continue;
      }
      paintRaster(canvas, raster, frame.left, frame.top, vw, vh, highlight);
      for (const a of anchors) visibleIn[a.id].push(spec.view);
      const labels = placeLabels(anchors, frame);
      svg += labelSvg(labels, highlight);
      views.push({
        view: spec.view,
        label: spec.label,
        azimuth: spec.azimuth,
        elevation: spec.elevation,
        cell: [cx, cy, cellW, GRID.cellHeight],
        density: round(density),
        labels,
      });
      break;
    }
  }

  // Shell table.
  const { area, sum, volume } = measureShells(source, owner);
  const records: IShellRecord[] = shells.map((s) => {
    const touches: number[] = [];
    for (const o of shells) {
      if (o.id === s.id) continue;
      if (s.lo.every((v, a) => v <= o.hi[a] && o.lo[a] <= s.hi[a]))
        touches.push(o.id);
    }
    const A = area[s.id] || 1;
    return {
      id: s.id,
      triangles: counts[s.id],
      lo: roundTriple(s.lo),
      hi: roundTriple(s.hi),
      centroid: roundTriple([
        sum[3 * s.id] / A,
        sum[3 * s.id + 1] / A,
        sum[3 * s.id + 2] / A,
      ]),
      signedVolume: round(volume[s.id]),
      touches,
      colour: hex(shellColour(s.id)),
      hidden: !drawn[s.id],
      highlighted: highlight.has(s.id),
      visibleIn: visibleIn[s.id],
    };
  });

  // Legend: in the eighth cell, or a band under the grid for large prints.
  const slot = SHELL_VIEWS.length;
  const legend = legendFits
    ? {
        x: (slot % GRID.columns) * cellW,
        y: GRID.header + Math.floor(slot / GRID.columns) * GRID.cellHeight,
        w: cellW,
        perColumn: legendRows,
        columns: 4,
      }
    : {
        x: 0,
        y: GRID.header + rows * GRID.cellHeight,
        w: width,
        perColumn: Math.ceil(shells.length / 12),
        columns: 12,
      };
  canvas.fill(
    legend.x + 3,
    legend.y + 3,
    legend.w - 6,
    (legendFits ? GRID.cellHeight : legendBand) - 6,
    SHEET_INK.panel,
  );
  svg += svgText(
    legend.x + 12,
    legend.y + 24,
    'Shells · triangles',
    17,
    SHEET_INK.text,
    {
      bold: true,
    },
  );
  const colW = Math.floor((legend.w - 2 * GRID.pad) / legend.columns);
  for (const r of records) {
    const col = Math.floor(r.id / legend.perColumn),
      row = r.id % legend.perColumn;
    const x = legend.x + GRID.pad + col * colW,
      y = legend.y + figureTop + row * LABEL.pitch;
    const fill = r.hidden ? 'none' : r.colour;
    svg += `<rect x="${x}" y="${y}" width="30" height="${LABEL.height - 2}" rx="3" fill="${fill}" stroke="${r.colour}" stroke-width="2"/>`;
    svg += svgText(
      x + 15,
      y + 14,
      String(r.id),
      13,
      r.hidden
        ? SHEET_INK.muted
        : luminance(shellColour(r.id)) > 0.55
          ? '#000'
          : '#fff',
      { bold: true, anchor: 'middle' },
    );
    svg += svgText(
      x + 36,
      y + 14,
      r.triangles +
        (r.hidden ? ' hidden' : r.visibleIn.length ? '' : ' unseen'),
      13,
      r.hidden ? SHEET_INK.muted : SHEET_INK.text,
    );
  }

  // Header.
  const hidden = records.filter((r) => r.hidden).length;
  const title =
    options.title ??
    (source.modelId ? 'Shell map · ' + source.modelId : 'Shell map');
  svg += svgText(14, 30, title, 24, SHEET_INK.text, { bold: true });
  svg += svgText(
    14,
    54,
    [
      `${shells.length} shells`,
      `${owner.length} triangles`,
      hidden ? `${hidden} not drawn` : '',
      minTriangles ? `hiding < ${minTriangles} triangles` : '',
      highlight.size
        ? `highlight ${[...highlight].sort((a, b) => a - b).join(', ')}`
        : '',
      zoom ? 'zoomed' : '',
      `front ${forward}${yaw ? ' ' + yaw + '°' : ''}`,
      source.sha256 ? 'sha ' + source.sha256.slice(0, 12) : '',
      'numbers are shell ordinals in first-triangle order',
    ]
      .filter(Boolean)
      .join(' · '),
    15,
    SHEET_INK.muted,
  );

  const table: IShellTable = {
    ...(source.modelId ? { modelId: source.modelId } : {}),
    ...(source.sha256 ? { sha256: source.sha256 } : {}),
    triangles: owner.length,
    forward,
    yaw,
    minTriangles,
    ...(zoom
      ? { zoom: { lo: roundTriple(zoom.lo), hi: roundTriple(zoom.hi) } }
      : {}),
    sheet: { width, height },
    views,
    shells: records,
  };
  return { png: await canvas.png(svg), table };
}

function labelSvg(
  labels: readonly ILabelBox[],
  highlight: ReadonlySet<number>,
) {
  let lines = '',
    boxes = '';
  for (const { id, anchor, box } of labels) {
    const [x, y, w, h] = box;
    const muted = highlight.size > 0 && !highlight.has(id);
    const colour = muted ? GREY : shellColour(id);
    const left = anchor[0] < x;
    const ex = left ? x : x + w,
      ey = y + h / 2;
    const stroke = hex(colour);
    lines +=
      `<line x1="${ex}" y1="${ey}" x2="${anchor[0]}" y2="${anchor[1]}" stroke="#000" stroke-opacity="0.75" stroke-width="3.2"/>` +
      `<line x1="${ex}" y1="${ey}" x2="${anchor[0]}" y2="${anchor[1]}" stroke="${stroke}" stroke-width="1.4"/>` +
      `<circle cx="${anchor[0]}" cy="${anchor[1]}" r="3.2" fill="${stroke}" stroke="#000" stroke-width="1.4"/>`;
    boxes +=
      `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="4" fill="${stroke}" stroke="#000" stroke-width="1"/>` +
      svgText(
        x + w / 2,
        y + h - 4.5,
        String(id),
        14,
        luminance(colour) > 0.55 ? '#000' : '#fff',
        {
          bold: true,
          anchor: 'middle',
        },
      );
  }
  return lines + boxes;
}
