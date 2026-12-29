import { useLayoutEffect, type RefObject } from 'react';

import { rectsOverlap } from '../tabletop/labelReserve';
import { observeMapDock, visibleMapRects } from './observeMapDock';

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
      (top ? r.top - box.top : box.bottom - r.bottom) - 4,
    );
  }
  return space;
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
    const place = (keep: readonly DOMRect[], figures: readonly DOMRect[]) => {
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
      // Stay put across tab changes whenever the current edge is still clear.
      const current = sheet.style.placeSelf;
      if (sheet.style.maxHeight) sheet.style.maxHeight = '';
      let clear = { dock: current, space: 0 };
      let route = clear;
      for (const dock of new Set([current, '', 'start', 'start end', 'end'])) {
        if (sheet.style.placeSelf !== dock) sheet.style.placeSelf = dock;
        const box = sheet.getBoundingClientRect();
        const top = dock.startsWith('start');
        const room = spaceAtEdge(box, top, keep);
        const space = Math.min(room, spaceAtEdge(box, top, units));
        if (space === box.height) return;
        if (space > clear.space) clear = { dock, space };
        if (room > route.space) route = { dock, space: room };
      }
      // Try a shorter scrolling sheet before sacrificing any unit. When even
      // the heading and one row cannot fit, the mover and first step win.
      const minimum = 2 * 44;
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
    };
  }, [root, panel, actor, inspected, steps]);
}
