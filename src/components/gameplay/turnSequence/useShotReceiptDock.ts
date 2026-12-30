import { useLayoutEffect, useRef, type RefObject } from 'react';

import type { IAttackResolvedPayload } from '@/types/gameplay';

import { observeMapDock } from '../compactBattle/observeMapDock';
import { battleOverlayScope } from '../HexMapDisplay/useMapInteraction.fitInsets';
import { rectsOverlap } from '../tabletop/labelReserve';

/** Prefer the two bottom corners. A full-width review can instead open
 * downwards from a clear gap between the shot and the controls. */
export function useShotReceiptDock(
  shot?: IAttackResolvedPayload,
): RefObject<HTMLElement | null> {
  const ref = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const receipt = ref.current;
    const frame = receipt?.parentElement;
    if (!shot || !receipt || !frame) return;
    const board = battleOverlayScope(frame);
    const marks = [
      ...board.querySelectorAll(
        '[data-testid="reviewed-shot-marker"], [data-map-fit-inset], [data-map-label-inset], [data-battle-panel]',
      ),
    ].filter((node) => !node.contains(receipt) && !receipt.contains(node));
    const stop = observeMapDock(
      board,
      receipt,
      [shot.attackerId, shot.targetId],
      marks,
      (keep) => {
        const { left, right, top } = frame.getBoundingClientRect();
        const { width, height, y } = receipt.getBoundingClientRect();
        // Measure from the CSS bottom edge even after an earlier lift.
        const base = y + (parseFloat(receipt.style.marginBottom) || 0);
        const edgeAt = (row: number) =>
          [left, right - width].find(
            (x) =>
              !keep.some((box) =>
                rectsOverlap({ x, y: row, width, height }, box),
              ),
          );
        let edge = edgeAt(base);
        let lift = 0;
        if (edge === undefined) {
          // A gap starts at the frame or just below a measured obstacle.
          // Anchor the top so unfolding the facts leaves the arrows in place.
          const rows = [top, ...keep.map((box) => box.bottom + 4)];
          for (const row of rows.sort((a, b) => b - a)) {
            if (row < top || row >= base) continue;
            edge = edgeAt(row);
            if (edge === undefined) continue;
            lift = base - row;
            break;
          }
        }
        const swap = edge !== undefined && edge !== left;
        receipt.style.left = swap ? 'auto' : '';
        receipt.style.right = swap ? '0px' : '';
        receipt.style.marginBottom = lift ? `${lift}px` : '';
      },
    );
    return () => {
      stop();
      receipt.style.left = '';
      receipt.style.right = '';
      receipt.style.marginBottom = '';
    };
  }, [shot]);
  return ref;
}
