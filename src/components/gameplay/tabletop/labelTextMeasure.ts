/**
 * Measured widths for tabletop tag names, so each plate fits its own text in
 * the font the browser actually draws (bold names run wider than a per-char
 * estimate: "Commando" is 71.5 px at 13px bold, not 61).
 *
 * One offscreen canvas per measurer; `measureText` reads font metrics only,
 * never layout, and every width is cached, so the layout pass stays cheap on
 * every pan and zoom. Where text cannot be measured (SSR, jsdom's stub canvas
 * reporting zero) this returns null and the layout keeps its deterministic
 * character estimate.
 *
 * @spec openspec/specs/tactical-map-interface/spec.md
 */
import { useEffect, useState } from 'react';

import type { ILabelPlateMetrics, LabelTextMeasure } from './labelLayout';

/** Bound on cached widths; visible names are few, so this is never hot. */
const CACHE_LIMIT = 512;
const TAG_FONT_WEIGHT = 700;

export function createLabelTextMeasure(
  fontFamily: string,
): LabelTextMeasure | null {
  if (typeof document === 'undefined') return null;
  let context: CanvasRenderingContext2D | null = null;
  try {
    context = document.createElement('canvas').getContext('2d');
  } catch {
    return null;
  }
  if (!context || typeof context.measureText !== 'function') return null;
  const family = fontFamily.trim() || 'sans-serif';
  const fontFor = (px: number) => `${TAG_FONT_WEIGHT} ${px}px ${family}`;
  context.font = fontFor(13);
  // A stub canvas measures everything as zero: no usable metrics here.
  if (!(context.measureText('M').width > 0)) return null;

  const ctx = context;
  const cache = new Map<string, number>();
  return (text: string, plate: ILabelPlateMetrics): number => {
    const key = `${plate.fontPx}|${text}`;
    const hit = cache.get(key);
    if (hit !== undefined) return hit;
    ctx.font = fontFor(plate.fontPx);
    const width = ctx.measureText(text).width;
    if (cache.size >= CACHE_LIMIT) cache.clear();
    cache.set(key, width);
    return width;
  };
}

/**
 * Measurer for the tag group `element`, built once it mounts from its
 * computed font family and rebuilt when web fonts finish loading. Null on
 * the first render and wherever text cannot be measured, so the server and
 * first client render agree on the estimate. Style is read here only, never
 * during a pan or zoom.
 */
export function useLabelTextMeasure(
  element: Element | null,
): LabelTextMeasure | null {
  const [measure, setMeasure] = useState<LabelTextMeasure | null>(null);
  useEffect(() => {
    if (!element || typeof window === 'undefined') return;
    let live = true;
    const build = () => {
      if (!live) return;
      const next = createLabelTextMeasure(
        window.getComputedStyle(element).fontFamily,
      );
      if (next) setMeasure(() => next);
    };
    build();
    // Fallback-font widths until the web font arrives; measure again then.
    document.fonts?.ready?.then(build, () => undefined);
    return () => {
      live = false;
    };
  }, [element]);
  return measure;
}
