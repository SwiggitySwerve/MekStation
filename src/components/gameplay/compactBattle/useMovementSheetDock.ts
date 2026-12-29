import { useLayoutEffect, type RefObject } from 'react';

import { rectsOverlap } from '../tabletop/labelReserve';
import { observeMapDock } from './observeMapDock';

/** Move the record or phone team list between rails to clear the route.
 * Measure the miniature, including raised art, and first marker in screen
 * coordinates so the same rule holds after a camera turn or zoom. */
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
    const controls = board.querySelector('[data-testid="order-corner"]');
    const place = (keep: readonly DOMRect[]) => {
      // Stay put across tab changes whenever the current edge is still clear.
      const current = sheet.style.placeSelf;
      if (sheet.style.maxHeight) sheet.style.maxHeight = '';
      let best = { dock: current, space: 0 };
      for (const dock of new Set([current, '', 'start', 'start end'])) {
        if (sheet.style.placeSelf !== dock) sheet.style.placeSelf = dock;
        const box = sheet.getBoundingClientRect();
        const hits = keep.filter((r) => rectsOverlap(box, r));
        if (!hits.length) return;
        const space = Math.min(
          ...hits.map((r) => (dock ? r.top - box.top : box.bottom - r.bottom)),
        );
        if (space > best.space) best = { dock, space };
      }
      // A long record can reach the pad even on the opposite rail. Keep at
      // least the heading and one row, and let the existing body scroll.
      sheet.style.placeSelf = best.dock;
      if (best.space >= 2 * 44 + 4)
        sheet.style.maxHeight = Math.floor(best.space - 4) + 'px';
    };
    const stop = observeMapDock(
      board,
      sheet,
      [actor, inspected],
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
