/**
 * One image per ground plate, painted once per page from the drawn marks.
 * A browser redraws every brush mark of a vector pattern at each new camera
 * scale. An image is only resized, so zooming no longer pays for the detail.
 * @spec docs/features/playing-a-battle.md
 */
import { useSyncExternalStore } from 'react';

import { logger } from '@/utils/logger';

import { GROUND_PLATE } from './NaturalGroundPlate';

/** Pixels per board unit: sharp at the closest desktop zoom. */
const DENSITY = 3;
/** The repeat runs on past each side, so smoothing never meets a blank edge. */
const BLEED = 1;

/** Where a plate image lies in its pattern, in board units. */
export const GROUND_RASTER_FRAME = {
  x: -BLEED,
  y: -BLEED,
  width: GROUND_PLATE.width + 2 * BLEED,
  height: GROUND_PLATE.height + 2 * BLEED,
} as const;

type GroundRasters = ReadonlyMap<string, string>;

let rasters: GroundRasters | undefined;
let started = false;
const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Image addresses by pattern id, once all of them can be shown. */
export function useGroundRasters(): GroundRasters | undefined {
  return useSyncExternalStore(
    subscribe,
    () => rasters,
    () => undefined,
  );
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('Ground plate image failed'));
    image.src = src;
  });
}

/** The pattern alone in a picture of its own, painted upright. */
function plateSource(pattern: SVGPatternElement): string {
  const tile = pattern.cloneNode(true) as SVGPatternElement;
  tile.removeAttribute('patternTransform');
  const { x, y, width, height } = GROUND_RASTER_FRAME;
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${x} ${y} ${width} ${height}"` +
    ` width="${width * DENSITY}" height="${height * DENSITY}">` +
    new XMLSerializer().serializeToString(tile) +
    `<rect x="${x}" y="${y}" width="${width}" height="${height}" fill="url(#${tile.id})"/></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

/** Holds the loaded images, so the browser can show them without a gap. */
const loaded: HTMLImageElement[] = [];

/** Paint the mounted plates in the background. Every board then changes over
 * in one step. On any failure they keep the drawn marks. */
export async function paintGroundRasters(
  patterns: readonly SVGPatternElement[],
): Promise<void> {
  if (started || typeof ImageData === 'undefined') return;
  started = true;
  try {
    const canvas = document.createElement('canvas');
    canvas.width = GROUND_RASTER_FRAME.width * DENSITY;
    canvas.height = GROUND_RASTER_FRAME.height * DENSITY;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (!context) return;
    const painted = await Promise.all(
      patterns.map(async (pattern): Promise<[string, HTMLImageElement]> => {
        const drawing = await loadImage(plateSource(pattern));
        // Nothing waits between these lines: the plates share one canvas.
        context.clearRect(0, 0, canvas.width, canvas.height);
        context.drawImage(drawing, 0, 0, canvas.width, canvas.height);
        const href = canvas.toDataURL('image/png');
        if (!href.startsWith('data:image/png'))
          throw new Error('Ground plate canvas is unavailable');
        return [pattern.id, await loadImage(href)];
      }),
    );
    loaded.push(...painted.map(([, image]) => image));
    rasters = new Map(painted.map(([id, image]) => [id, image.src]));
    listeners.forEach((listener) => listener());
  } catch {
    logger.warn('Ground plate images unavailable. Using vector art.');
  }
}
