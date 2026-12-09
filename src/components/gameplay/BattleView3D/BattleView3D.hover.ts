/**
 * Shared bits of the lazily loaded 3D scene modules (three is imported only
 * by the scene chunk).
 */

import { useCallback, useRef } from 'react';

import type { IHexCoordinate } from '@/types/gameplay';

import { coordToKey } from '@/utils/gameplay/hexMath';

import type { BattleView3DSceneProps } from './BattleView3D.types';

/** A click whose pointer moved further than this was an orbit drag. */
export const CLICK_DRAG_TOLERANCE_PX = 4;

export type HoverDispatch = (hex: IHexCoordinate | null) => void;

/** Forward hover changes only when the hovered hex changes. */
export function useHoverDispatch(
  onHexHover: BattleView3DSceneProps['onHexHover'],
): HoverDispatch {
  const lastKey = useRef<string | null>(null);
  return useCallback(
    (hex) => {
      const key = hex ? coordToKey(hex) : null;
      if (key === lastKey.current) return;
      lastKey.current = key;
      onHexHover?.(hex);
    },
    [onHexHover],
  );
}
