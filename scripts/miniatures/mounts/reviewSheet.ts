/**
 * Contact sheet for judging a prepared miniature, painted by the game's own
 * miniature painter: studio views as in the Workshop gallery, and the board
 * at true play size and at 4x, in both team colours on light and dark ground.
 * A second model is drawn at identical cameras and scale for before/after.
 * @spec openspec/changes/render-battle-miniatures/specs/unit-sprite-system/spec.md
 * @spec openspec/changes/render-battle-miniatures/specs/tactical-map-interface/spec.md
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';

import { boardScale } from '@/components/gameplay/battleMiniatures/boardScale';
import { rotateMapPoint } from '@/components/gameplay/HexMapDisplay/projection';
import { hexPath } from '@/components/gameplay/HexMapDisplay/renderHelpers';
import { projectTabletopVertex } from '@/components/gameplay/HexMapDisplay/tabletopProjection';
import { decodeMiniature } from '@/components/gameplay/miniatureAssets/decode';
import { modelBody } from '@/components/gameplay/miniatureAssets/gallery';
import {
  assetFile,
  assetIdentity,
  type IMiniatureAsset,
  type IMiniaturePack,
} from '@/components/gameplay/miniatureAssets/pack';
import { DEFAULT_MINIATURE_ANGLE } from '@/components/gameplay/miniatureWorkshop/loadout/view';
import {
  MechPartGroup,
  MechPartMaterial,
  type IMechPart,
} from '@/components/gameplay/tabletop/mechKitParts';
import {
  measureMechModelBounds,
  type IMechMeshBounds,
} from '@/components/gameplay/tabletop/mechMesh';
import {
  placeOnGround,
  MechPosture,
  type IMechPose,
  type TabletopVertexProjector,
} from '@/components/gameplay/tabletop/mechMeshGround';
import { sculptPalette } from '@/components/gameplay/tabletop/mechPalette';
import { paintMiniature } from '@/components/gameplay/tabletop/miniatureRendering/paintMiniature';
import { studioCamera } from '@/components/gameplay/tabletop/miniatureRendering/studioCamera';
import { GameSide } from '@/types/gameplay';

import {
  resizeRgba,
  SHEET_INK,
  SheetCanvas,
  svgText,
  type Triple,
} from './shellSheet';

// ---------------------------------------------------------------------------
// Cameras
// ---------------------------------------------------------------------------

/** Straight down, front of the model toward the bottom of the cell. */
const topDown: TabletopVertexProjector = (x, y, _height, steps) =>
  rotateMapPoint({ x, y }, steps);

export interface IStudioView {
  readonly key: string;
  readonly label: string;
  /** Degrees; the gallery thumbnail uses the Workshop default. */
  readonly angle: number;
  readonly top?: boolean;
}

export const STUDIO_VIEWS: readonly IStudioView[] = [
  {
    key: 'hero',
    label: `Hero ${DEFAULT_MINIATURE_ANGLE}°`,
    angle: DEFAULT_MINIATURE_ANGLE,
  },
  { key: 'front', label: 'Front 180°', angle: 180 },
  { key: 'side', label: 'Side 103°', angle: 103 },
  { key: 'opposite', label: 'Opposite 222°', angle: 222 },
  { key: 'rear', label: 'Rear 0°', angle: 0 },
  { key: 'top', label: 'Top down', angle: 180, top: true },
];

/** Close-ups reuse the first three studio cameras. */
export const CLOSE_VIEWS: readonly IStudioView[] = STUDIO_VIEWS.slice(0, 3);

export interface IBoardPose extends IMechPose {
  readonly key: string;
  readonly label: string;
}

/** Map camera at its first step. Heading 2 shows the front three-quarter. */
export const BOARD_POSES: readonly IBoardPose[] = [
  {
    key: 'table',
    label: 'Table angle',
    headingSteps: 2,
    twistSteps: 0,
    posture: MechPosture.Standing,
  },
  {
    key: 'twist-minus',
    label: 'Torso twist −60°',
    headingSteps: 2,
    twistSteps: -1,
    posture: MechPosture.Standing,
  },
  {
    key: 'twist-plus',
    label: 'Torso twist +60°',
    headingSteps: 2,
    twistSteps: 1,
    posture: MechPosture.Standing,
  },
  {
    key: 'prone',
    label: 'Prone',
    headingSteps: 2,
    twistSteps: 0,
    posture: MechPosture.Prone,
  },
  {
    key: 'wrecked',
    label: 'Wrecked',
    headingSteps: 2,
    twistSteps: 0,
    posture: MechPosture.Wrecked,
  },
];

export enum Ground {
  Light = 'light',
  Dark = 'dark',
}
export const GROUND: Record<
  Ground,
  { fill: string; tile: string; edge: string }
> = {
  [Ground.Light]: { fill: '#c9c1a6', tile: '#bdb497', edge: '#8c8468' },
  [Ground.Dark]: { fill: '#262c33', tile: '#30373f', edge: '#58626d' },
};
const TEAM_LABEL: Record<GameSide.Player | GameSide.Opponent, string> = {
  [GameSide.Player]: 'player',
  [GameSide.Opponent]: 'opponent',
};

export interface IBoardScale {
  readonly key: string;
  readonly label: string;
  /** Sheet pixels per map unit. */
  readonly display: number;
  /** Density the board paints at for this zoom (TabletopMech). */
  readonly paint: number;
}

/** At zoom 1 the board paints at density 2 and shows one pixel per unit;
 * above zoom 2.5 it paints at density 5. */
export const BOARD_SCALES: readonly IBoardScale[] = [
  {
    key: 'play',
    label: 'Board, true play size (zoom 1)',
    display: 1,
    paint: 2,
  },
  { key: 'x4', label: 'Board at 4× (zoom 4)', display: 4, paint: 5 },
];

/** Every team on every ground at play size; at 4× two contrasting pairs. */
const PLAY_COMBOS = [
  [GameSide.Player, Ground.Light],
  [GameSide.Opponent, Ground.Light],
  [GameSide.Player, Ground.Dark],
  [GameSide.Opponent, Ground.Dark],
] as const;
const ZOOM_COMBOS = [
  [GameSide.Player, Ground.Light],
  [GameSide.Opponent, Ground.Dark],
] as const;

// ---------------------------------------------------------------------------
// Models
// ---------------------------------------------------------------------------

export interface IReviewModel {
  readonly id: string;
  readonly studio: readonly IMechPart[];
  readonly board: readonly IMechPart[];
  readonly tonnage: number;
  readonly files?: Readonly<
    Record<
      'board' | 'studio',
      { readonly sha256: string; readonly triangles: number }
    >
  >;
}

export interface IReviewRegion {
  readonly name: string;
  /** Studio model space: x right, y forward, z up, in tabletop units. */
  readonly lo: Triple;
  readonly hi: Triple;
}

const sha256 = (data: Uint8Array) =>
  createHash('sha256').update(data).digest('hex');

/** Read `<pack dir>/<id>` through the game decoder after checking both
 * files against the pack manifest. */
export function loadPackModel(spec: string, tonnage?: number): IReviewModel {
  const dir = dirname(spec),
    id = basename(spec);
  const manifestPath = join(dir, 'manifest.json');
  if (!existsSync(manifestPath)) throw Error('No manifest.json in ' + dir);
  const pack = JSON.parse(readFileSync(manifestPath, 'utf8')) as Partial<
    IMiniaturePack & { models: IMiniatureAsset[] }
  >;
  const body = pack.bodies?.find((b) => b.models.some((m) => m.id === id));
  const asset =
    pack.models?.find((m) => m.id === id) ??
    body?.models.find((m) => m.id === id);
  if (!asset) throw Error(`${id} is not in ${manifestPath}`);
  const files = {} as Record<
    'board' | 'studio',
    { sha256: string; triangles: number }
  >;
  const parts = {} as Record<'board' | 'studio', readonly IMechPart[]>;
  for (const level of ['board', 'studio'] as const) {
    const file = join(dir, assetFile(id, level));
    if (!existsSync(file)) throw Error('Missing ' + file);
    const bytes = readFileSync(file);
    const digest = sha256(bytes);
    if (bytes.length !== asset[level].bytes || digest !== asset[level].sha256)
      throw Error(`${file} does not match its manifest digest`);
    parts[level] = decodeMiniature(
      new Uint8Array(bytes).buffer,
      assetIdentity(asset, level),
    );
    files[level] = { sha256: digest, triangles: asset[level].triangles };
  }
  const tons =
    tonnage ??
    body?.tonnage ??
    (asset.mountTrial
      ? modelBody(asset.mountTrial.stockId)?.tonnage
      : undefined);
  if (tons === undefined) throw Error(`No tonnage for ${id}; pass --tonnage`);
  return { id, studio: parts.studio, board: parts.board, tonnage: tons, files };
}

/** Bounding box of geometry present in one model and absent in the other,
 * in studio model space. Undefined when the two agree within `tolerance`. */
export function changedRegion(
  before: IReviewModel,
  after: IReviewModel,
  tolerance = 0.8,
): IReviewRegion | undefined {
  const points = (parts: readonly IMechPart[]) => {
    const out: number[] = [];
    for (const p of parts) {
      const s = p.skin?.positions;
      if (!s) continue;
      for (let i = 0; i < s.length; i += 3)
        for (let a = 0; a < 3; a++)
          out.push(s[i + a] * p.size[a] + p.center[a]);
    }
    return out;
  };
  const key = (x: number, y: number, z: number) =>
    Math.floor(x / tolerance) +
    ',' +
    Math.floor(y / tolerance) +
    ',' +
    Math.floor(z / tolerance);
  const grid = (pts: number[]) => {
    const cells = new Set<string>();
    for (let i = 0; i < pts.length; i += 3)
      cells.add(key(pts[i], pts[i + 1], pts[i + 2]));
    return cells;
  };
  const near = (cells: Set<string>, x: number, y: number, z: number) => {
    for (const dx of [-1, 0, 1])
      for (const dy of [-1, 0, 1])
        for (const dz of [-1, 0, 1])
          if (
            cells.has(
              key(x + dx * tolerance, y + dy * tolerance, z + dz * tolerance),
            )
          )
            return true;
    return false;
  };
  const a = points(before.studio),
    b = points(after.studio);
  const ga = grid(a),
    gb = grid(b);
  const xs: number[][] = [[], [], []];
  for (const [pts, other] of [
    [a, gb],
    [b, ga],
  ] as const)
    for (let i = 0; i < pts.length; i += 3)
      if (!near(other, pts[i], pts[i + 1], pts[i + 2]))
        for (let k = 0; k < 3; k++) xs[k].push(pts[i + k]);
  if (xs[0].length < 12) return;
  // Trim stray simplification differences at the 2% tails.
  const lo: number[] = [],
    hi: number[] = [];
  for (const axis of xs) {
    axis.sort((p, q) => p - q);
    lo.push(axis[Math.floor(axis.length * 0.02)] - 1);
    hi.push(axis[Math.ceil(axis.length * 0.98) - 1] + 1);
  }
  return {
    name: 'changed',
    lo: lo as unknown as Triple,
    hi: hi as unknown as Triple,
  };
}

// ---------------------------------------------------------------------------
// Layout
// ---------------------------------------------------------------------------

export enum ReviewSection {
  Studio = 'studio',
  Close = 'close',
  Play = 'play',
  Zoom = 'x4',
}

export interface IReviewCell {
  readonly section: ReviewSection;
  readonly rect: readonly [x: number, y: number, w: number, h: number];
  readonly model: number;
  readonly view?: string;
  readonly pose?: string;
  readonly region?: string;
  readonly team?: GameSide;
  readonly ground?: Ground;
  readonly title: string;
  readonly caption: string;
}

export interface IReviewSectionRect {
  readonly section: ReviewSection;
  readonly title: string;
  readonly y: number;
}

export interface IReviewLayoutInput {
  readonly width: number;
  readonly models: readonly string[];
  readonly regions: readonly string[];
  /** Figure area needed by one board cell at play size and at 4×, in pixels. */
  readonly play: readonly [w: number, h: number];
  readonly x4: readonly [w: number, h: number];
}

export interface IReviewLayout {
  readonly width: number;
  readonly height: number;
  readonly sections: readonly IReviewSectionRect[];
  readonly cells: readonly IReviewCell[];
}

const HEADER = 76,
  SECTION = 34,
  CAPTION = 42,
  SMALL_CAPTION = 18,
  PAD = 6;

/** Pure layout; the same input always gives the same rectangles. */
export function reviewLayout(input: IReviewLayoutInput): IReviewLayout {
  const { models, regions } = input;
  const tag = (m: number) =>
    models.length > 1
      ? (m === 0 ? 'before · ' : 'after · ') + models[m]
      : models[m];
  const cells: IReviewCell[] = [];
  const sections: IReviewSectionRect[] = [];
  let y = HEADER;
  const section = (s: ReviewSection, title: string) => {
    sections.push({ section: s, title, y });
    y += SECTION;
  };
  // The 4x and play-size rows may need a wider page; size it first.
  const zw = Math.max(
    Math.floor(input.width / BOARD_POSES.length),
    input.x4[0] + 2 * PAD,
  );
  const combos = BOARD_POSES.length * PLAY_COMBOS.length;
  const pw = Math.max(
    Math.floor(input.width / combos),
    input.play[0] + 2 * PAD,
  );
  const width = Math.max(input.width, zw * BOARD_POSES.length, pw * combos);
  // Studio: a row per model, identical cameras in each column.
  const studioW = Math.floor(width / STUDIO_VIEWS.length);
  section(ReviewSection.Studio, 'Studio · Workshop gallery camera');
  for (let m = 0; m < models.length; m++) {
    STUDIO_VIEWS.forEach((v, i) =>
      cells.push({
        section: ReviewSection.Studio,
        rect: [i * studioW, y, studioW, studioW + CAPTION - 30],
        model: m,
        view: v.key,
        title: v.label,
        caption: tag(m),
      }),
    );
    y += studioW + CAPTION - 30;
  }
  // Close-ups: per region, each camera with the models side by side.
  for (const region of regions) {
    section(ReviewSection.Close, 'Close-up · ' + region);
    const n = CLOSE_VIEWS.length * models.length;
    const w = Math.min(420, Math.floor(width / n));
    const h = Math.round(w * 0.86) + CAPTION;
    CLOSE_VIEWS.forEach((v, i) => {
      for (let m = 0; m < models.length; m++)
        cells.push({
          section: ReviewSection.Close,
          rect: [(i * models.length + m) * w, y, w, h],
          model: m,
          view: v.key,
          region,
          title: v.label,
          caption: tag(m),
        });
    });
    y += h;
  }
  // Board at 4×: a row per model for each contrasting team and ground.
  const zwFull = Math.floor(width / BOARD_POSES.length);
  const pwFull = Math.floor(width / combos);
  const zh = input.x4[1] + 2 * PAD + CAPTION;
  section(
    ReviewSection.Zoom,
    BOARD_SCALES[1].label + ' · painted at density 5, 4 px per map unit',
  );
  for (const [team, ground] of ZOOM_COMBOS)
    for (let m = 0; m < models.length; m++) {
      BOARD_POSES.forEach((p, i) =>
        cells.push({
          section: ReviewSection.Zoom,
          rect: [i * zwFull, y, zwFull, zh],
          model: m,
          pose: p.key,
          team,
          ground,
          title: p.label,
          caption: `${tag(m)} · ${TEAM_LABEL[team]} on ${ground}`,
        }),
      );
      y += zh;
    }
  // Play size: every team and ground per pose, a row per model.
  const ph = input.play[1] + 2 * PAD + SMALL_CAPTION;
  section(
    ReviewSection.Play,
    BOARD_SCALES[0].label +
      ' · painted at density 2, 1 px per map unit · each pose: player/light, opponent/light, player/dark, opponent/dark',
  );
  y += SMALL_CAPTION; // pose names over each group of four
  for (let m = 0; m < models.length; m++) {
    BOARD_POSES.forEach((p, i) =>
      PLAY_COMBOS.forEach(([team, ground], j) =>
        cells.push({
          section: ReviewSection.Play,
          rect: [(i * PLAY_COMBOS.length + j) * pwFull, y, pwFull, ph],
          model: m,
          pose: p.key,
          team,
          ground,
          title: p.label,
          caption: models[m],
        }),
      ),
    );
    y += ph;
  }
  return { width, height: y + PAD, sections, cells };
}

// ---------------------------------------------------------------------------
// Painting
// ---------------------------------------------------------------------------

interface IBox {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}
const unite = (a: IBox, b: IMechMeshBounds): IBox => ({
  minX: Math.min(a.minX, b.minX),
  maxX: Math.max(a.maxX, b.maxX),
  minY: Math.min(a.minY, b.minY),
  maxY: Math.max(a.maxY, b.maxY),
});
const EMPTY: IBox = {
  minX: Infinity,
  maxX: -Infinity,
  minY: Infinity,
  maxY: -Infinity,
};

export const studioPose = (v: IStudioView): IMechPose => ({
  headingSteps: v.angle / 60,
  twistSteps: 0,
  posture: MechPosture.Standing,
});
export const studioProjector = (v: IStudioView): TabletopVertexProjector =>
  v.top ? topDown : studioCamera;

/** The play hex under the figure, from the board's own outline path. */
const hexCorners = (() => {
  const nums = hexPath(0, 0)
    .match(/-?\d+(?:\.\d+)?/g)!
    .map(Number);
  const out: [number, number][] = [];
  for (let i = 0; i < nums.length; i += 2) {
    const p = projectTabletopVertex(nums[i], nums[i + 1], 0, 0);
    out.push([p.x, p.y]);
  }
  return out;
})();
const hexBox: IBox = hexCorners.reduce(
  (b, [x, y]) => ({
    minX: Math.min(b.minX, x),
    maxX: Math.max(b.maxX, x),
    minY: Math.min(b.minY, y),
    maxY: Math.max(b.maxY, y),
  }),
  EMPTY,
);

/** Paint one pose with the game painter, resampled to the display scale. */
export async function paint(
  parts: readonly IMechPart[],
  pose: IMechPose,
  project: TabletopVertexProjector,
  side: GameSide,
  paintDensity: number,
  display: number,
): Promise<{
  data: Uint8Array;
  width: number;
  height: number;
  x: number;
  y: number;
}> {
  const frame = paintMiniature(
    placeOnGround(parts, pose, project),
    sculptPalette(side, pose.posture === MechPosture.Wrecked),
    paintDensity,
  );
  const image = await resizeRgba(
    frame.rgba,
    frame.width,
    frame.height,
    display / paintDensity,
  );
  return { ...image, x: frame.x, y: frame.y };
}

export interface IReviewSheetOptions {
  readonly title?: string;
  readonly regions?: readonly IReviewRegion[];
  /** At least 1600 px; widened when 4× cells need more room. */
  readonly width?: number;
}

export interface IReviewSheetMeta {
  readonly title: string;
  readonly sheet: { readonly width: number; readonly height: number };
  readonly models: readonly {
    readonly id: string;
    readonly tag: string;
    readonly tonnage: number;
    readonly files?: IReviewModel['files'];
  }[];
  readonly studioDensity: number;
  readonly regions: readonly (IReviewRegion & { readonly density: number })[];
  readonly sections: readonly IReviewSectionRect[];
  readonly cells: readonly IReviewCell[];
}

export async function renderReviewSheet(
  models: readonly IReviewModel[],
  options: IReviewSheetOptions = {},
): Promise<{ png: Buffer; meta: IReviewSheetMeta }> {
  if (models.length < 1 || models.length > 2)
    throw Error('A review sheet shows one model or a before/after pair');
  const width = options.width ?? 1800;
  if (!Number.isFinite(width) || width < 1600)
    throw Error('Review sheets are at least 1600 px wide');
  const regions = options.regions ?? [];
  const boards = models.map((m) => boardScale(m.board, m.tonnage));

  // Board extents over every pose and model, with the hex.
  let boardBox = hexBox;
  for (const parts of boards)
    for (const pose of BOARD_POSES)
      boardBox = unite(
        boardBox,
        measureMechModelBounds(parts, pose, projectTabletopVertex),
      );
  const extent = (s: IBoardScale): [number, number] => [
    Math.ceil((boardBox.maxX - boardBox.minX) * s.display),
    Math.ceil((boardBox.maxY - boardBox.minY) * s.display),
  ];
  const layout = reviewLayout({
    width,
    models: models.map((m) => m.id),
    regions: regions.map((r) => r.name),
    play: extent(BOARD_SCALES[0]),
    x4: extent(BOARD_SCALES[1]),
  });
  const canvas = new SheetCanvas(layout.width, layout.height, SHEET_INK.page);

  // One studio scale for every view and model, so columns compare exactly.
  const studioBoxes = STUDIO_VIEWS.map((v) =>
    models.reduce(
      (box, m) =>
        unite(
          box,
          measureMechModelBounds(m.studio, studioPose(v), studioProjector(v)),
        ),
      EMPTY,
    ),
  );
  const studioCell = layout.cells.find(
    (c) => c.section === ReviewSection.Studio,
  )!;
  const inner = (c: IReviewCell, caption = CAPTION) =>
    [c.rect[2] - 2 * PAD, c.rect[3] - caption - 2 * PAD] as const;
  const [sw, sh] = inner(studioCell);
  const studioDensity = Math.min(
    ...studioBoxes.map((b) =>
      Math.min(sw / (b.maxX - b.minX), sh / (b.maxY - b.minY)),
    ),
  );

  // Close-up regions, projected through the same vertex path as the model.
  const regionBoxes = regions.map((r) =>
    CLOSE_VIEWS.map((v) => {
      const part: IMechPart = {
        id: 'region/' + r.name,
        material: MechPartMaterial.Armor,
        group: MechPartGroup.Lower,
        center: [0, 1, 2].map(
          (a) => (r.lo[a] + r.hi[a]) / 2,
        ) as unknown as Triple,
        size: [0, 1, 2].map((a) =>
          Math.max(1e-3, r.hi[a] - r.lo[a]),
        ) as unknown as Triple,
        bevel: 0,
      };
      return measureMechModelBounds([part], studioPose(v), studioProjector(v));
    }),
  );
  const closeCell = layout.cells.find((c) => c.section === ReviewSection.Close);
  const regionDensity = regionBoxes.map((boxes) => {
    if (!closeCell) return 0;
    const [w, h] = inner(closeCell);
    return Math.min(
      40,
      ...boxes.map((b) =>
        Math.min(w / (b.maxX - b.minX), h / (b.maxY - b.minY)),
      ),
    );
  });

  let under = '',
    over = '';
  for (const s of layout.sections) {
    canvas.fill(0, s.y + 4, layout.width, SECTION - 6, SHEET_INK.panel);
    over += svgText(12, s.y + 24, s.title, 17, SHEET_INK.accent, {
      bold: true,
    });
  }
  const tags = models.map((_, i) =>
    models.length > 1 ? (i === 0 ? 'before' : 'after') : 'model',
  );
  const title =
    options.title ?? 'Review · ' + models.map((m) => m.id).join(' → ');
  over += svgText(14, 32, title, 24, SHEET_INK.text, { bold: true });
  over += svgText(
    14,
    58,
    models
      .map(
        (m, i) =>
          `${tags[i]} ${m.id} (${m.tonnage} t` +
          (m.files
            ? `, board ${m.files.board.sha256.slice(0, 10)}, studio ${m.files.studio.sha256.slice(0, 10)}`
            : '') +
          ')',
      )
      .join(' · ') + ' · painted by the game painter',
    15,
    SHEET_INK.muted,
  );

  // Pass 1: panels, grounds, hexes and labels. Pass 2: figures over them.
  const jobs: (() => Promise<void>)[] = [];
  for (const cell of layout.cells) {
    const [x, y, w, h] = cell.rect;
    const parts = models[cell.model];
    const small = cell.section === ReviewSection.Play;
    const caption = small ? SMALL_CAPTION : CAPTION;
    const area = [
      x + PAD,
      y + caption + PAD,
      w - 2 * PAD,
      h - caption - 2 * PAD,
    ] as const;
    if (small) {
      if (cell.team === GameSide.Player && cell.ground === Ground.Light)
        over += svgText(x + 4, y + 13, cell.caption, 11, SHEET_INK.muted);
    } else {
      over += svgText(x + 8, y + 18, cell.title, 15, SHEET_INK.text, {
        bold: true,
      });
      over += svgText(x + 8, y + 35, cell.caption, 13, SHEET_INK.muted);
    }
    if (
      cell.section === ReviewSection.Studio ||
      cell.section === ReviewSection.Close
    ) {
      canvas.fill(x + 2, y + 2, w - 4, h - 4, SHEET_INK.panel);
      const v = STUDIO_VIEWS.find((s) => s.key === cell.view)!;
      const r = cell.region
        ? regions.findIndex((q) => q.name === cell.region)
        : -1;
      const box =
        r >= 0
          ? regionBoxes[r][CLOSE_VIEWS.indexOf(v)]
          : studioBoxes[STUDIO_VIEWS.indexOf(v)];
      const display = r >= 0 ? regionDensity[r] : studioDensity;
      const ox = area[0] + area[2] / 2 - ((box.minX + box.maxX) / 2) * display;
      const oy = area[1] + area[3] / 2 - ((box.minY + box.maxY) / 2) * display;
      jobs.push(async () => {
        const image = await paint(
          parts.studio,
          studioPose(v),
          studioProjector(v),
          GameSide.Player,
          Math.min(display * 2, 24),
          display,
        );
        canvas.blit(
          image.data,
          image.width,
          image.height,
          Math.round(ox + image.x * display),
          Math.round(oy + image.y * display),
          area,
        );
      });
      continue;
    }
    const scale =
      cell.section === ReviewSection.Zoom ? BOARD_SCALES[1] : BOARD_SCALES[0];
    const pose = BOARD_POSES.find((p) => p.key === cell.pose)!;
    const g = GROUND[cell.ground!];
    const ox =
      area[0] +
      area[2] / 2 -
      ((boardBox.minX + boardBox.maxX) / 2) * scale.display;
    const oy =
      area[1] +
      area[3] / 2 -
      ((boardBox.minY + boardBox.maxY) / 2) * scale.display;
    under += `<rect x="${x + 1}" y="${y + caption}" width="${w - 2}" height="${h - caption - 1}" fill="${g.fill}"/>`;
    under +=
      '<polygon points="' +
      hexCorners
        .map(
          ([hx, hy]) =>
            `${(ox + hx * scale.display).toFixed(2)},${(oy + hy * scale.display).toFixed(2)}`,
        )
        .join(' ') +
      `" fill="${g.tile}" stroke="${g.edge}" stroke-width="${scale.display > 1 ? 2 : 1}"/>`;
    jobs.push(async () => {
      const image = await paint(
        boards[cell.model],
        pose,
        projectTabletopVertex,
        cell.team!,
        scale.paint,
        scale.display,
      );
      canvas.blit(
        image.data,
        image.width,
        image.height,
        Math.round(ox + image.x * scale.display),
        Math.round(oy + image.y * scale.display),
        area,
      );
    });
  }
  const play = layout.sections.find((s) => s.section === ReviewSection.Play)!;
  for (const p of BOARD_POSES) {
    const first = layout.cells.find(
      (c) => c.section === ReviewSection.Play && c.pose === p.key,
    )!;
    over += svgText(
      first.rect[0] + 4,
      play.y + SECTION + 13,
      p.label,
      13,
      SHEET_INK.text,
      {
        bold: true,
      },
    );
  }
  await canvas.underlay(under);
  for (const job of jobs) await job();

  const meta: IReviewSheetMeta = {
    title,
    sheet: { width: layout.width, height: layout.height },
    models: models.map((m, i) => ({
      id: m.id,
      tag: tags[i],
      tonnage: m.tonnage,
      ...(m.files ? { files: m.files } : {}),
    })),
    studioDensity: Math.round(studioDensity * 1000) / 1000,
    regions: regions.map((r, i) => ({
      ...r,
      density: Math.round(regionDensity[i] * 1000) / 1000,
    })),
    sections: layout.sections,
    cells: layout.cells,
  };
  return { png: await canvas.png(over), meta };
}
