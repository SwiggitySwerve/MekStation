import { useLayoutEffect, type RefObject } from 'react';

import {
  READ_ONLY_UNIT_RECORD,
  sameFitInsets,
} from '../HexMapDisplay/useMapInteraction.fitInsets';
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

/** Scan upwards to the first gap that fits. If none does, keep the
 * largest opening, preferring the lower one on a tie. */
function betweenUnits(
  box: DOMRect,
  top: number,
  obstacles: readonly DOMRect[],
  desired: number,
) {
  const rail = new DOMRect(box.left, top, box.width, box.bottom - top);
  let bottom = box.bottom;
  let best = { lift: 0, space: 0 };
  const consider = (ceiling: number) => {
    const lift = Math.ceil(box.bottom - bottom);
    const space = box.bottom - lift - ceiling;
    if (space > best.space) best = { lift, space };
  };
  for (const r of obstacles
    .filter((r) => rectsOverlap(rail, r))
    .sort((a, b) => b.bottom - a.bottom)) {
    consider(r.bottom + gap);
    if (best.space >= desired) return best;
    bottom = Math.min(bottom, r.top - gap);
  }
  consider(top);
  return best;
}

/** Move an inspector or phone team list without moving the camera. */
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
    const armor = sheet.querySelector<HTMLElement>('[data-armor-table]');
    const weapons = sheet.querySelector<HTMLElement>(
      '[data-testid="weapons-section"]',
    );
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
      // A summary should show as much as the board allows. Expanded lists
      // and the team roster only need room for the heading and one row.
      const summary =
        (armor?.isConnected &&
          !armor.hidden &&
          armor.hasAttribute('data-armor-overview')) ||
        (weapons?.isConnected &&
          !weapons.hidden &&
          !weapons.hasAttribute('data-full-names'));
      if (summary || clear.space < minimum) {
        for (const [dock, box] of rails) {
          const { lift, space } = betweenUnits(
            box,
            ceiling,
            obstacles,
            summary ? box.height : minimum,
          );
          if (space < minimum || space <= clear.space) continue;
          sheet.style.bottom = lift + 'px';
          clear = { dock, space };
          if (!summary || space >= box.height) break;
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
    let stop: (() => void) | undefined;
    const release = () => {
      if (!stop) return;
      stop();
      stop = undefined;
      previous = undefined;
      sheet.style.placeSelf = '';
      sheet.style.maxHeight = '';
      sheet.style.bottom = '';
    };
    // C3 eligibility can change while the same unit and draft stay open.
    // Watch only the record marker, never the styles written by placement.
    const sync = () => {
      if (sheet.matches(READ_ONLY_UNIT_RECORD)) return release();
      stop ??= observeMapDock(
        board,
        sheet,
        [actor],
        [waypoint, controls],
        place,
        [armor, weapons],
      );
    };
    const mode = panel === 'unit' ? new MutationObserver(sync) : null;
    mode?.observe(sheet, { attributeFilter: ['data-unit-record'] });
    sync();
    return () => {
      mode?.disconnect();
      release();
    };
  }, [root, panel, actor, inspected, steps]);
}
