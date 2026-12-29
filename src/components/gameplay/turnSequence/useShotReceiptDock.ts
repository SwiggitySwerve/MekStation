import { useLayoutEffect, useRef, type RefObject } from 'react';

import type { IAttackResolvedPayload } from '@/types/gameplay';

import { observeMapDock } from '../compactBattle/observeMapDock';
import { battleOverlayScope } from '../HexMapDisplay/useMapInteraction.fitInsets';
import { rectsOverlap } from '../tabletop/labelReserve';

/** Leave the live result above the unit button unless it hides a participant
 * or the roll and the space over the order buttons is clear. */
export function useShotReceiptDock(
  shot?: IAttackResolvedPayload,
): RefObject<HTMLElement | null> {
  const ref = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const receipt = ref.current;
    const frame = receipt?.parentElement;
    if (!shot || !receipt || !frame) return;
    const board = battleOverlayScope(frame);
    const marker = board.querySelector('[data-testid="reviewed-shot-marker"]');
    const stop = observeMapDock(
      board,
      receipt,
      [shot.attackerId, shot.targetId],
      [marker],
      (keep) => {
        const { left, right } = frame.getBoundingClientRect();
        const { width, height, y } = receipt.getBoundingClientRect();
        const blocked = (x: number) =>
          keep.some((box) => rectsOverlap({ x, y, width, height }, box));
        const swap = blocked(left) && !blocked(right - width);
        receipt.style.left = swap ? 'auto' : '';
        receipt.style.right = swap ? '0px' : '';
      },
    );
    return () => {
      stop();
      receipt.style.left = '';
      receipt.style.right = '';
    };
  }, [shot]);
  return ref;
}
