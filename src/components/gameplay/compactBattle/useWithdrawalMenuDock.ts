import { useLayoutEffect, type RefObject } from 'react';

import { battleOverlayScope } from '../HexMapDisplay/useMapInteraction.fitInsets';
import { rectsOverlap } from '../tabletop/labelReserve';
import { rectInside } from '../tabletop/labelSlots';
import { useBattleSurface } from './BattleSurface';
import {
  MAP_TOKENS,
  MAP_TOKENS_AND_NAMES,
  observeMapDock,
  visibleMapRects,
} from './observeMapDock';

interface IMenuOffset {
  readonly dx: number;
  readonly dy: number;
}

/** Keep the question under the round bar if either side is clear. On a
 * narrow phone the next opening can be below the unit instead. */
export function withdrawalMenuOffset(
  area: DOMRect,
  bounds: DOMRect,
  keep: readonly DOMRect[],
  prices: readonly DOMRect[],
  figures: readonly DOMRect[] = [],
  preferred?: IMenuOffset,
): IMenuOffset | undefined {
  const anchor = { dx: 0, dy: 0 };
  const sides = [...keep, ...prices, ...figures].flatMap((r) => [
    { dx: Math.floor(r.left - area.right - 4), dy: 0 },
    { dx: Math.ceil(r.right - area.left + 4), dy: 0 },
  ]);
  // Leave the base ring below a projected miniature visible as well.
  const below = keep.map((r) => ({
    dx: 0,
    dy: Math.ceil(r.bottom - area.top + 24),
  }));
  const offsets = [
    ...(preferred ? [preferred] : []),
    anchor,
    ...sides.sort((a, b) => Math.abs(a.dx) - Math.abs(b.dx)),
    ...below.sort((a, b) => a.dy - b.dy),
  ];
  if (prices.length) {
    const bottom = Math.max(...prices.map((r) => r.bottom));
    offsets.push({ dx: 0, dy: Math.ceil(bottom - area.top + 4) });
  }
  // Prefer open ground. When the whole range cannot fit beside the
  // question, keep its edge between costs so no number is split in two.
  let nearest;
  let whole;
  let overFigure;
  for (const offset of offsets) {
    // Slide sideways to avoid an enemy tint. Only an ally or a movement
    // cost can justify pulling the menu down away from the round bar.
    if (offset.dy && overFigure) break;
    const moved = new DOMRect(
      area.x + offset.dx,
      area.y + offset.dy,
      area.width,
      area.height,
    );
    if (
      (offset !== anchor && !rectInside(moved, bounds, 0)) ||
      keep.some((r) => rectsOverlap(moved, r))
    )
      continue;
    const covered = prices.filter((r) => rectsOverlap(moved, r, -1));
    if (!covered.length && !figures.some((r) => rectsOverlap(moved, r)))
      return offset;
    // A blocked opener must not outrank any of the question's own options.
    if (offset === preferred) continue;
    nearest ??= offset;
    if (!covered.length) overFigure ??= offset;
    else if (covered.every((r) => rectInside(r, moved, -1))) whole ??= offset;
  }
  return overFigure ?? whole ?? nearest;
}

/** Keep the opener's offset while the compass fits there. Otherwise,
 * a narrower gap between movement costs can fit the question alone. */
export function useWithdrawalMenuDock(
  wrapper: RefObject<HTMLDivElement | null>,
  unitId: string | null,
): void {
  const surface = useBattleSurface();
  const sides = surface?.mapSides;
  const onMenu = surface?.panel === 'menu';
  useLayoutEffect(() => {
    if (!onMenu || !unitId) return;
    const menu = wrapper.current?.closest<HTMLElement>(
      '[data-battle-panel="menu"]',
    );
    if (!menu) return;
    const board = battleOverlayScope(menu);
    const units = [unitId];
    sides?.forEach((side, id) => {
      if (id !== unitId && side === sides.get(unitId)) units.push(id);
    });
    // Unlike tabletop labels, Orbit's names are projected over the board
    // independently of this menu. Reserve those along with the figures.
    const names = [
      ...board.querySelectorAll<SVGSVGElement>(
        '[data-testid="battle-view-3d"] svg[data-unit-id]',
      ),
    ].filter((tag) => units.includes(tag.dataset.unitId!));
    let menuOffset: IMenuOffset | undefined;
    const stop = observeMapDock(board, menu, units, names, (keep, figures) => {
      const box = menu.getBoundingClientRect();
      const style = getComputedStyle(menu);
      const px = (key: string) => parseFloat(style.getPropertyValue(key));
      // Start from the CSS anchor, not the offset from the last camera frame.
      const x = box.left - (parseFloat(menu.style.left) || 0);
      const y = box.top - (parseFloat(menu.style.top) || 0);
      const frame = board.getBoundingClientRect();
      const edge = px('--edge');
      const step = px('--tool-step');
      const inset = edge + (menu.hasAttribute('data-phone-menu') ? 0 : step);
      const bounds = new DOMRect(
        frame.left + inset,
        y,
        frame.width - 2 * inset,
        frame.bottom - edge - step - y,
      );
      // A camera turn or resize can replace the SVG costs under an open menu.
      const prices = visibleMapRects(
        board.querySelectorAll('[data-movement-badge-mp-cost] > rect'),
      );
      // Tabletop names move around the full menu. Only the smaller
      // question needs to dodge the names already placed beside it.
      const asking = !!menu.querySelector('[data-withdraw-options]');
      const pieces = visibleMapRects(
        board.querySelectorAll(asking ? MAP_TOKENS_AND_NAMES : MAP_TOKENS),
      );
      // Reserve all three tool rows for the menu, even when its actions
      // wrap into two. The compass alone can use a narrower, shorter gap.
      const height = asking
        ? box.height
        : Math.max(box.height, px('--three-tool-rows'));
      const offset = withdrawalMenuOffset(
        new DOMRect(x, y, box.width, height),
        bounds,
        keep,
        prices,
        [...pieces, ...figures],
        asking ? menuOffset : undefined,
      );
      // Keep a second tap at the opener over the same part of the board.
      if (!asking) menuOffset = offset;
      const left = offset?.dx ? offset.dx + 'px' : '';
      const top = offset?.dy ? offset.dy + 'px' : '';
      if (menu.style.left !== left) menu.style.left = left;
      if (menu.style.top !== top) menu.style.top = top;
    });
    return () => {
      stop();
      menu.style.left = '';
      menu.style.top = '';
    };
  }, [wrapper, unitId, sides, onMenu]);
}
