import { useMemo, useState } from 'react';

import type { IHexCoordinate, IMovementRangeHex } from '@/types/gameplay';

import { turnsWhileProne } from '@/lib/battle-session/planning/movementIntent';
import { useGameplaySelector } from '@/stores/useGameplayStore';

import type {
  GameplayLayoutProps,
  IGameplayMovementHover,
} from './GameplayLayout.types';

const NO_HEXES: readonly IMovementRangeHex[] = [];
const NO_PATH: readonly IHexCoordinate[] = [];

interface GameplayLayoutHover extends IGameplayMovementHover {
  readonly hoveredHex: IHexCoordinate | null | undefined;
  readonly onHexHover: ((hex: IHexCoordinate | null) => void) | undefined;
}

interface GameplayLayoutHoverProps {
  readonly resolveMovementHover: GameplayLayoutProps['resolveMovementHover'];
  readonly hoveredHex: IHexCoordinate | null | undefined;
  readonly onHexHover: ((hex: IHexCoordinate | null) => void) | undefined;
  readonly movementRange: readonly IMovementRangeHex[];
  readonly hoverMovementInfo: IMovementRangeHex | undefined;
  readonly highlightPath: readonly IHexCoordinate[];
  readonly hoverMpCost: number | undefined;
  readonly hoverUnreachable: boolean;
}

/**
 * Hover inputs for the layout (perf P2). With `resolveMovementHover` the
 * layout owns the hovered hex, so a hover re-renders the layout (map and
 * dock both draw it) but not the page above. Without it, the caller's hover
 * props pass through unchanged. A unit ordered to turn while prone goes
 * nowhere, so it gets no hexes to move to
 * and no preview of a move under the pointer.
 */
export function useGameplayLayoutHover({
  resolveMovementHover,
  ...props
}: GameplayLayoutHoverProps): GameplayLayoutHover {
  const [ownHoveredHex, setOwnHoveredHex] = useState<IHexCoordinate | null>(
    null,
  );
  const ownHover = useMemo(
    () => resolveMovementHover?.(ownHoveredHex),
    [resolveMovementHover, ownHoveredHex],
  );
  const stayingProne = useGameplaySelector((state) =>
    turnsWhileProne(state.movementIntent),
  );
  const hover = ownHover
    ? {
        ...ownHover,
        hoveredHex: ownHoveredHex,
        onHexHover: setOwnHoveredHex,
      }
    : props;
  if (!stayingProne) return hover;
  return {
    ...hover,
    movementRange: NO_HEXES,
    hoverMovementInfo: undefined,
    highlightPath: NO_PATH,
    hoverMpCost: undefined,
    hoverUnreachable: false,
  };
}
