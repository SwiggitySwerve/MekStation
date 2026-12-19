/**
 * Module sheet: weapon modules shown alone, each beside a reference style
 * of its family, at both detail levels from the side, front, top and three
 * quarters, plus true board size. Every image goes through the pack encoder,
 * the game decoder and the game painter, so it shows what a seat receives.
 * @spec openspec/changes/render-battle-miniatures/specs/unit-sprite-system/spec.md
 */
import { boardScale } from '@/components/gameplay/battleMiniatures/boardScale';
import { projectTabletopVertex } from '@/components/gameplay/HexMapDisplay/tabletopProjection';
import { decodeMiniature } from '@/components/gameplay/miniatureAssets/decode';
import { DEFAULT_MINIATURE_ANGLE } from '@/components/gameplay/miniatureWorkshop/loadout/view';
import { G } from '@/components/gameplay/miniatureWorkshop/sculpture/sculpt';
import { scaleMechParts } from '@/components/gameplay/tabletop/mechKit';
import { type IMechPart } from '@/components/gameplay/tabletop/mechKitParts';
import {
  measureMechModelBounds,
  type IMechMeshBounds,
} from '@/components/gameplay/tabletop/mechMesh';
import { GameSide } from '@/types/gameplay';

import { encodeMiniature } from '../encode';
import {
  LEVELS,
  MountLevel,
  sculpt,
  surfaceDigest,
  surfaces,
} from './geometry';
import {
  BOARD_POSES,
  BOARD_SCALES,
  Ground,
  GROUND,
  paint,
  studioPose,
  studioProjector,
  type IStudioView,
} from './reviewSheet';
import { SHEET_INK, SheetCanvas, svgText, type Triple } from './shellSheet';
import {
  isModuleStyle,
  MODULE_STYLES,
  parseStyle,
  sculptCandidate,
  type ModuleStyle,
} from './weapons';

/** Orthographic-style studio views of a module. The bore points forward. */
export const MODULE_VIEWS: readonly IStudioView[] = [
  { key: 'side', label: 'Side', angle: 90 },
  { key: 'front', label: 'Front', angle: 180 },
  { key: 'top', label: 'Top', angle: 180, top: true },
  {
    key: 'three-quarter',
    label: `Three-quarter ${DEFAULT_MINIATURE_ANGLE}°`,
    angle: DEFAULT_MINIATURE_ANGLE,
  },
];

export interface IModuleModel {
  readonly style: string;
  readonly registered: boolean;
  readonly parts: Readonly<Record<MountLevel, readonly IMechPart[]>>;
  readonly triangles: Readonly<Record<MountLevel, number>>;
  /** Studio bounds in module units: x right, y along the bore, z up. */
  readonly lo: Triple;
  readonly hi: Triple;
  /** Rack wells and muzzle crowns at studio detail. */
  readonly tubes: number;
  readonly barrels: number;
}

/** Author, merge, encode and decode one level, exactly as a seat receives it. */
function moduleLevel(style: string, level: MountLevel) {
  const authored = sculpt(level, (f) => sculptCandidate(f, style));
  // Alone, a module is the whole figure, so it takes the grounded group.
  const merged = surfaces(authored, G.Lower);
  const identity = {
    id: 'module-' + style,
    level,
    sourceHash: surfaceDigest(merged),
  };
  const bytes = encodeMiniature(merged, {
    ...identity,
    credit: 'MekStation weapon module review',
  });
  const parts = decodeMiniature(new Uint8Array(bytes).buffer, identity);
  return { authored, parts };
}

export function moduleModel(style: string): IModuleModel {
  const levels = Object.fromEntries(
    LEVELS.map((level) => [level, moduleLevel(style, level)]),
  ) as Record<MountLevel, ReturnType<typeof moduleLevel>>;
  const lo: [number, number, number] = [Infinity, Infinity, Infinity],
    hi: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  for (const p of levels[MountLevel.Studio].parts)
    for (let i = 0; i < p.skin.positions.length; i += 3)
      for (let a = 0; a < 3; a++) {
        const v = p.skin.positions[i + a] * p.size[a] + p.center[a];
        lo[a] = Math.min(lo[a], v);
        hi[a] = Math.max(hi[a], v);
      }
  const ids = levels[MountLevel.Studio].authored.map((p) => p.id);
  return {
    style,
    registered: isModuleStyle(style),
    parts: {
      [MountLevel.Board]: levels[MountLevel.Board].parts,
      [MountLevel.Studio]: levels[MountLevel.Studio].parts,
    },
    triangles: {
      [MountLevel.Board]: triangleCount(levels[MountLevel.Board].parts),
      [MountLevel.Studio]: triangleCount(levels[MountLevel.Studio].parts),
    },
    lo,
    hi,
    tubes: ids.filter((id) => /\/well\/\d+$/.test(id)).length,
    barrels: ids.filter((id) => /\/crown$/.test(id)).length,
  };
}

const triangleCount = (parts: readonly IMechPart[]) =>
  parts.reduce((n, p) => n + (p.skin?.indices.length ?? 0) / 3, 0);

/** The registered style of the same family nearest in variant, size and
 * rating, for side-by-side comparison. */
export function referenceStyle(style: string): ModuleStyle {
  const want = parseStyle(style);
  const score = (s: ModuleStyle) => {
    const p = parseStyle(s);
    return (
      (p.family === want.family ? 0 : 1000) +
      (p.variant === want.variant ? 0 : p.variant ? 60 : 30) +
      Math.abs(p.size - want.size) * 10 +
      Math.abs((p.rating ?? 0) - (want.rating ?? 0)) * 0.1
    );
  };
  return [...MODULE_STYLES]
    .filter((s) => s !== style)
    .sort((a, b) => score(a) - score(b))[0];
}

// ---------------------------------------------------------------------------
// Sheet
// ---------------------------------------------------------------------------

export interface IModuleSheetOptions {
  readonly title?: string;
  /** Body tonnage for the true board size cells. */
  readonly tonnage?: number;
  /** Seat scale from module units to body units; the pilot uses 1.26-1.73. */
  readonly seatScale?: number;
}

export interface IModuleSheetRow {
  readonly style: string;
  readonly reference: string;
}

const CELL = 214,
  ROW = 178,
  BOARD_CELL = 120,
  HEAD = 58,
  BLOCK_HEAD = 30,
  CAPTION = 18,
  PAD = 6,
  LABEL = 150;

interface IBox {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}
const EMPTY: IBox = {
  minX: Infinity,
  maxX: -Infinity,
  minY: Infinity,
  maxY: -Infinity,
};
const unite = (a: IBox, b: IMechMeshBounds): IBox => ({
  minX: Math.min(a.minX, b.minX),
  maxX: Math.max(a.maxX, b.maxX),
  minY: Math.min(a.minY, b.minY),
  maxY: Math.max(a.maxY, b.maxY),
});

const describe = (m: IModuleModel) =>
  [
    m.registered ? 'registered' : 'draft',
    m.tubes ? m.tubes + (m.tubes === 1 ? ' tube' : ' tubes') : '',
    m.barrels ? m.barrels + (m.barrels === 1 ? ' barrel' : ' barrels') : '',
    `${(m.hi[0] - m.lo[0]).toFixed(2)} × ${(m.hi[1] - m.lo[1]).toFixed(2)} × ${(m.hi[2] - m.lo[2]).toFixed(2)} u`,
    `board ${m.triangles.board} / studio ${m.triangles.studio} tri`,
  ]
    .filter(Boolean)
    .join(' · ');

export async function renderModuleSheet(
  rows: readonly IModuleSheetRow[],
  options: IModuleSheetOptions = {},
): Promise<{ png: Buffer; meta: unknown }> {
  if (!rows.length) throw Error('A module sheet needs at least one style');
  const tonnage = options.tonnage ?? 35,
    seatScale = options.seatScale ?? 1.45;
  const table = BOARD_POSES[0];
  const width = LABEL + 8 * CELL + 2 * BOARD_CELL + 12;
  const blockHeight = BLOCK_HEAD + 2 * ROW + 10;
  const height = HEAD + rows.length * blockHeight;
  const canvas = new SheetCanvas(width, height, SHEET_INK.page);
  let under = '',
    over = '';
  over += svgText(
    14,
    30,
    options.title ?? 'Weapon modules · ' + rows.map((r) => r.style).join(', '),
    22,
    SHEET_INK.text,
    { bold: true },
  );
  over += svgText(
    14,
    50,
    `Studio cells share one scale per block (bar = 1 module unit). Board cells: board detail at true play size and 4×, seat scale ${seatScale}, ${tonnage} t body, table angle. Painted by the game painter.`,
    13,
    SHEET_INK.muted,
  );
  const jobs: (() => Promise<void>)[] = [];
  const meta: unknown[] = [];
  for (const [b, row] of rows.entries()) {
    const models = [moduleModel(row.style), moduleModel(row.reference)];
    const top = HEAD + b * blockHeight;
    canvas.fill(0, top + 2, width, BLOCK_HEAD - 4, SHEET_INK.panel);
    over += svgText(
      12,
      top + 21,
      row.style + '   vs reference ' + row.reference,
      16,
      SHEET_INK.accent,
      { bold: true },
    );
    // One density for every studio cell in the block.
    const boxes = MODULE_VIEWS.map((v) =>
      models.reduce(
        (box, m) =>
          LEVELS.reduce(
            (inner, level) =>
              unite(
                inner,
                measureMechModelBounds(
                  m.parts[level],
                  studioPose(v),
                  studioProjector(v),
                ),
              ),
            box,
          ),
        EMPTY,
      ),
    );
    const inner = [CELL - 2 * PAD, ROW - CAPTION - 2 * PAD - 14] as const;
    const density = Math.min(
      ...boxes.map((x) =>
        Math.min(inner[0] / (x.maxX - x.minX), inner[1] / (x.maxY - x.minY)),
      ),
    );
    const boards = models.map((m) =>
      boardScale(scaleMechParts(m.parts[MountLevel.Board], seatScale), tonnage),
    );
    const boardBox = boards.reduce(
      (box, parts) =>
        unite(box, measureMechModelBounds(parts, table, projectTabletopVertex)),
      EMPTY,
    );
    for (const [r, model] of models.entries()) {
      const y = top + BLOCK_HEAD + r * ROW;
      over += svgText(
        10,
        y + 22,
        r === 0 ? 'Style' : 'Reference',
        14,
        SHEET_INK.text,
        { bold: true },
      );
      over += svgText(10, y + 40, model.style, 12, SHEET_INK.accent);
      const facts = describe(model).split(' · ');
      for (const [i, line] of facts.entries())
        over += svgText(10, y + 58 + i * 16, line, 11, SHEET_INK.muted);
      // Scale bar: one module unit at this block's density.
      const bar = Math.max(4, density);
      over += `<line x1="10" y1="${y + ROW - 18}" x2="${10 + bar}" y2="${y + ROW - 18}" stroke="${SHEET_INK.text}" stroke-width="3"/>`;
      over += svgText(14 + bar, y + ROW - 14, '1 u', 11, SHEET_INK.muted);
      for (const [l, level] of LEVELS.entries())
        for (const [v, view] of MODULE_VIEWS.entries()) {
          const x = LABEL + (l * MODULE_VIEWS.length + v) * CELL;
          canvas.fill(x + 2, y + 2, CELL - 4, ROW - 4, SHEET_INK.panel);
          if (r === 0)
            over += svgText(
              x + 6,
              y + 14,
              (level === MountLevel.Board ? 'Board · ' : 'Studio · ') +
                view.label,
              11,
              SHEET_INK.muted,
            );
          const area = [
            x + PAD,
            y + CAPTION + PAD,
            CELL - 2 * PAD,
            ROW - CAPTION - 2 * PAD,
          ] as const;
          const box = boxes[v];
          const ox =
            area[0] + area[2] / 2 - ((box.minX + box.maxX) / 2) * density;
          const oy =
            area[1] + area[3] / 2 - ((box.minY + box.maxY) / 2) * density;
          jobs.push(async () => {
            const image = await paint(
              model.parts[level],
              studioPose(view),
              studioProjector(view),
              GameSide.Player,
              Math.min(density * 2, 24),
              density,
            );
            canvas.blit(
              image.data,
              image.width,
              image.height,
              Math.round(ox + image.x * density),
              Math.round(oy + image.y * density),
              area,
            );
          });
        }
      for (const [s, scale] of BOARD_SCALES.entries()) {
        const x = LABEL + 8 * CELL + s * BOARD_CELL;
        const g = GROUND[r === 0 ? Ground.Light : Ground.Dark];
        if (r === 0)
          over += svgText(
            x + 6,
            y + 14,
            s === 0 ? 'Board 1×' : 'Board 4×',
            11,
            SHEET_INK.muted,
          );
        under += `<rect x="${x + 2}" y="${y + CAPTION}" width="${BOARD_CELL - 4}" height="${ROW - CAPTION - 2}" fill="${g.fill}"/>`;
        const area = [
          x + PAD,
          y + CAPTION + PAD,
          BOARD_CELL - 2 * PAD,
          ROW - CAPTION - 2 * PAD,
        ] as const;
        const ox =
          area[0] +
          area[2] / 2 -
          ((boardBox.minX + boardBox.maxX) / 2) * scale.display;
        const oy =
          area[1] +
          area[3] / 2 -
          ((boardBox.minY + boardBox.maxY) / 2) * scale.display;
        jobs.push(async () => {
          const image = await paint(
            boards[r],
            table,
            projectTabletopVertex,
            r === 0 ? GameSide.Player : GameSide.Opponent,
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
    }
    meta.push({
      style: row.style,
      reference: row.reference,
      density: Math.round(density * 1000) / 1000,
      models: models.map((m) => ({
        style: m.style,
        registered: m.registered,
        tubes: m.tubes,
        barrels: m.barrels,
        triangles: m.triangles,
        lo: m.lo.map((v) => Math.round(v * 1000) / 1000),
        hi: m.hi.map((v) => Math.round(v * 1000) / 1000),
      })),
    });
  }
  await canvas.underlay(under);
  for (const job of jobs) await job();
  return {
    png: await canvas.png(over),
    meta: { tonnage, seatScale, rows: meta },
  };
}
