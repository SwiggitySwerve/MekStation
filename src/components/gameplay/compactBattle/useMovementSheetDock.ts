import { useLayoutEffect, type RefObject } from 'react';

import { sameFitInsets } from '../HexMapDisplay/useMapInteraction.fitInsets';
import { rectsOverlap } from '../tabletop/labelReserve';
import { observeMapDock, visibleMapRects } from './observeMapDock';

const gap = 4;
const minimum = 2 * 44; // Header and one touch row.

/** Available height from the dock edge, with a gap before the first hit. */
function spaceAtEdge(
  box: DOMRect,
  top: boolean,
  obstacles: readonly DOMRect[],
) {
  let space = box.height;
  for (const r of obstacles) {
    if (!rectsOverlap(box, r)) continue;
    space = Math.min(
      space,
      (top ? r.top - box.top : box.bottom - r.bottom) - gap,
    );
  }
  return space;
}

/** Both ends of the rail are occupied. Lift the sheet only as far as
 * the first usable gap, leaving the map and the unit positions alone. */
function betweenUnits(
  box: DOMRect,
  top: number,
  obstacles: readonly DOMRect[],
) {
  const rail = new DOMRect(box.left, top, box.width, box.bottom - top);
  let bottom = box.bottom;
  for (const r of obstacles
    .filter((r) => rectsOverlap(rail, r))
    .sort((a, b) => b.bottom - a.bottom)) {
    if (bottom - r.bottom - gap >= minimum) {
      top = r.bottom + gap;
      break;
    }
    bottom = Math.min(bottom, r.top - gap);
  }
  return { lift: box.bottom - bottom, space: bottom - top };
}

/** Move the record or phone team list without moving the camera. */
export function useMovementSheetDock(
  root: RefObject<HTMLDivElement | null>,
  panel: 'unit' | 'team' | null,
  actor: string | null,
  inspected: string | null,
  steps: number,
): void {
  useLayoutEffect(() => {
    const board = root.current;
    if (!panel || !actor || !board) return;
    const sheet = board.querySelector<HTMLElement>(
      `:scope > [data-battle-panel="${panel}"]`,
    );
    if (!sheet) return;
    const waypoint = board.querySelector('[data-testid^="waypoint-marker-"]');
    // The phone's hidden pad still has a layout box. Undo and Lock In
    // already sit in the bottom row, outside the sheet's grid area.
    const controls = board.querySelector(
      '[data-testid="order-corner"]:not([data-away])',
    );
    let previous: DOMRect[] | undefined;
    const place = (
      keep: readonly DOMRect[],
      figures: readonly DOMRect[],
      orbitFrame: boolean,
    ) => {
      // Names may move or disappear when the camera or an open panel changes.
      // Only measure the pieces drawn on this board, never movement prices.
      const map =
        board.querySelector('[data-testid="battle-view-3d"]') ?? board;
      const units = visibleMapRects(
        map.querySelectorAll(
          '[data-token-map-position], [data-testid="tabletop-label"]',
        ),
      );
      units.push(...figures);
      // Marching dashes redraw a stationary route. Resetting the sheet's
      // height on those frames can also reset a player's scroll position.
      const obstacles = [...keep, ...units];
      if (orbitFrame && sameFitInsets(previous, obstacles)) return;
      previous = obstacles;
      // Stay put across tab changes whenever the current edge is still clear.
      const current = sheet.style.placeSelf;
      if (sheet.style.maxHeight) sheet.style.maxHeight = '';
      if (sheet.style.bottom) sheet.style.bottom = '';
      const rails = new Map<string, DOMRect>();
      let ceiling = 0;
      let clear = { dock: current, space: 0 };
      let route = clear;
      for (const dock of new Set([current, '', 'start', 'start end', 'end'])) {
        if (sheet.style.placeSelf !== dock) sheet.style.placeSelf = dock;
        const box = sheet.getBoundingClientRect();
        const top = dock.startsWith('start');
        if (top) ceiling = box.top;
        else rails.set(dock, box);
        const room = spaceAtEdge(box, top, keep);
        const space = Math.min(room, spaceAtEdge(box, top, units));
        if (space === box.height) return;
        if (space > clear.space) clear = { dock, space };
        if (room > route.space) route = { dock, space: room };
      }
      if (clear.space < minimum) {
        for (const [dock, box] of rails) {
          const { lift, space } = betweenUnits(box, ceiling, obstacles);
          if (space < minimum) continue;
          sheet.style.bottom = Math.ceil(lift) + 'px';
          clear = { dock, space };
          break;
        }
      }
      // Only a crowded board with no usable gap needs to favour the mover.
      const best = clear.space >= minimum ? clear : route;
      sheet.style.placeSelf = best.dock;
      if (
        best.space >= minimum &&
        best.space < sheet.getBoundingClientRect().height
      )
        sheet.style.maxHeight = Math.floor(best.space) + 'px';
    };
    const stop = observeMapDock(
      board,
      sheet,
      [actor],
      [waypoint, controls],
      place,
    );
    return () => {
      stop();
      sheet.style.placeSelf = '';
      sheet.style.maxHeight = '';
      sheet.style.bottom = '';
    };
  }, [root, panel, actor, inspected, steps]);
}
