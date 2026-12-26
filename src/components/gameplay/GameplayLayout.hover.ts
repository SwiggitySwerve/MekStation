import { useMemo, useState } from 'react';

import type { IHexCoordinate } from '@/types/gameplay';

import { turnsWhileProne } from '@/lib/battle-session/planning/movementIntent';
import { useGameplaySelector } from '@/stores/useGameplayStore';

import type {
  GameplayLayoutProps,
  IGameplayMovementHover,
} from './GameplayLayout.types';

const NO_MOVEMENT: IGameplayMovementHover = {
  movementRange: [],
  hoverMovementInfo: undefined,
  highlightPath: [],
  hoverMpCost: undefined,
  hoverUnreachable: false,
};

interface GameplayLayoutHover extends IGameplayMovementHover {
  readonly hoveredHex: IHexCoordinate | null;
  readonly onHexHover: ((hex: IHexCoordinate | null) => void) | undefined;
}

/**
 * Hover inputs for the layout (perf P2). The layout owns the hovered hex, so
 * a hover re-renders the layout (map and dock both draw it) but not the page
 * above. Without `resolveMovementHover` nothing is plotted and hovering does
 * nothing. A unit ordered to turn while prone goes nowhere, so it gets no
 * hexes to move to and no preview of a move under the pointer.
 */
export function useGameplayLayoutHover(
  resolveMovementHover: GameplayLayoutProps['resolveMovementHover'],
): GameplayLayoutHover {
  const [hoveredHex, setHoveredHex] = useState<IHexCoordinate | null>(null);
  const movement = useMemo(
    () => resolveMovementHover?.(hoveredHex) ?? NO_MOVEMENT,
    [resolveMovementHover, hoveredHex],
  );
  const stayingProne = useGameplaySelector((state) =>
    turnsWhileProne(state.movementIntent),
  );
  return {
    ...(stayingProne ? NO_MOVEMENT : movement),
    hoveredHex: resolveMovementHover ? hoveredHex : null,
    onHexHover: resolveMovementHover ? setHoveredHex : undefined,
  };
}
