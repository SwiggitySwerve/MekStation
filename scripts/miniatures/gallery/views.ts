/**
 * Compare one candidate at a single detail level with fixed cameras and scale.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { IMechPart } from '@/components/gameplay/tabletop/mechKitParts';

import { partsFromSurfaces } from '@/components/gameplay/miniatureAssets/decode';
import { measureMechModelBounds } from '@/components/gameplay/tabletop/mechMesh';
import { GameSide } from '@/types/gameplay';

import type { IStockAlignment } from './review';

import {
  paint,
  STUDIO_VIEWS,
  studioPose,
  studioProjector,
} from '../mounts/reviewSheet';
import { SheetCanvas, SHEET_INK, svgText } from '../mounts/shellSheet';
import { GALLERY_SHEET } from './reviewLayout';

export interface IGalleryViews {
  readonly chassis: string;
  readonly modelId: string;
  readonly stockId: string;
  readonly loss: string;
  readonly original: readonly IMechPart[];
  readonly stripped: readonly IMechPart[];
  readonly stock: readonly IMechPart[];
  readonly custom: readonly IMechPart[];
  readonly damaged: readonly IMechPart[];
}

const { cell: CELL, stages: STAGES, cameras } = GALLERY_SHEET;
const VIEWS = cameras.map(({ key }) => {
  const camera = STUDIO_VIEWS.find((view) => view.key === key);
  if (!camera) throw Error('Unknown gallery camera ' + key);
  return camera;
});
const PAD = 12;

interface IGalleryViewFrame {
  readonly pose: ReturnType<typeof studioPose>;
  readonly project: ReturnType<typeof studioProjector>;
  readonly cx: number;
  readonly cy: number;
  readonly scale: number;
}

interface IGalleryFrames {
  readonly rows: readonly IGalleryViewFrame[];
  readonly scale: number;
  readonly locate: (
    weapon: readonly IMiniatureSurface[],
  ) => IStockAlignment['focus'];
}

export function frameGalleryViews(input: IGalleryViews): IGalleryFrames {
  // Each camera keeps its own center across all stages so removing a limb
  // does not shift the surviving parts or enlarge the damaged model.
  const rows = VIEWS.map((view) => {
    const pose = studioPose(view);
    const project = studioProjector(view);
    const boxes = STAGES.map(({ key }) => {
      if (!input[key].length)
        throw Error(`${input.modelId} has no ${key} geometry`);
      const box = measureMechModelBounds(input[key], pose, project);
      if (
        ![box.minX, box.minY, box.maxX, box.maxY].every(Number.isFinite) ||
        box.minX >= box.maxX ||
        box.minY >= box.maxY
      ) {
        throw Error(
          `${input.modelId} has invalid ${key} bounds in ${view.key}`,
        );
      }
      return box;
    });
    const left = Math.min(...boxes.map((b) => b.minX));
    const right = Math.max(...boxes.map((b) => b.maxX));
    const top = Math.min(...boxes.map((b) => b.minY));
    const bottom = Math.max(...boxes.map((b) => b.maxY));
    return {
      pose,
      project,
      cx: (left + right) / 2,
      cy: (top + bottom) / 2,
      scale: Math.min(
        (CELL.width - PAD * 2) / (right - left),
        (CELL.height - PAD * 2) / (bottom - top),
      ),
    };
  });
  const scale = Math.min(...rows.map((row) => row.scale));
  // Use the same projected skin, camera centers and common scale as the
  // intact sheet. A fitted weapon can sit well ahead of its socket, or
  // share it with another weapon. Its mounting point alone is insufficient.
  function locate(
    weapon: readonly IMiniatureSurface[],
  ): IStockAlignment['focus'] {
    if (!weapon.length) return;
    const parts = partsFromSurfaces('stock-fit', weapon);
    const focus: NonNullable<IStockAlignment['focus']> = {};
    for (const [i, { pose, project, cx, cy }] of rows.entries()) {
      const { minX, maxX, minY, maxY } = measureMechModelBounds(
        parts,
        pose,
        project,
      );
      if (!(minX < maxX && minY < maxY)) continue;
      const x = Math.floor(CELL.width / 2 + (minX - cx) * scale);
      const y = Math.floor(CELL.height / 2 + (minY - cy) * scale);
      const width = Math.ceil(CELL.width / 2 + (maxX - cx) * scale) - x;
      const height = Math.ceil(CELL.height / 2 + (maxY - cy) * scale) - y;
      if (
        x >= 0 &&
        y >= 0 &&
        x + width <= CELL.width &&
        y + height <= CELL.height
      )
        focus[cameras[i].key] = { x, y, width, height };
    }
    return Object.keys(focus).length ? focus : undefined;
  }
  return { rows, scale, locate };
}

export async function renderGalleryViews(
  input: IGalleryViews,
  { rows, scale } = frameGalleryViews(input),
): Promise<Buffer> {
  const canvas = new SheetCanvas(
    GALLERY_SHEET.width,
    GALLERY_SHEET.height,
    SHEET_INK.page,
  );
  let labels = svgText(14, 30, input.chassis, 23, SHEET_INK.text, {
    bold: true,
  });
  labels += svgText(
    14,
    54,
    `Model ${input.modelId}    ·    Stock ${input.stockId}    ·    Loss ${input.loss}`,
    15,
    SHEET_INK.muted,
  );
  labels += svgText(
    canvas.width - 14,
    29,
    'REVIEW CANDIDATE',
    15,
    SHEET_INK.accent,
    { bold: true, anchor: 'end' },
  );
  labels += svgText(
    canvas.width - 14,
    54,
    `Top ${VIEWS[0].angle}°    ·    Bottom ${VIEWS[1].angle}°`,
    14,
    SHEET_INK.muted,
    { anchor: 'end' },
  );
  for (const { key, title, x } of STAGES) {
    labels += svgText(x + CELL.width / 2, 86, title, 17, SHEET_INK.text, {
      anchor: 'middle',
      bold: true,
    });
    for (const [index, row] of rows.entries()) {
      const { y } = cameras[index];
      canvas.fill(x, y, CELL.width, CELL.height, SHEET_INK.panel);
      const image = await paint(
        input[key],
        row.pose,
        row.project,
        GameSide.Player,
        Math.min(2 * scale, 24),
        scale,
      );
      if (!image.data.some((value, i) => i % 4 === 3 && value > 0))
        throw Error(
          `${input.modelId} has a blank ${key} view in ${VIEWS[index].key}`,
        );
      canvas.blit(
        image.data,
        image.width,
        image.height,
        Math.round(x + CELL.width / 2 + (image.x - row.cx) * scale),
        Math.round(y + CELL.height / 2 + (image.y - row.cy) * scale),
        [x, y, CELL.width, CELL.height],
      );
    }
  }
  return canvas.png(labels);
}
