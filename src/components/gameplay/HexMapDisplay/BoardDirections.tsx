import React, {
  createContext,
  useContext,
  useLayoutEffect,
  useState,
} from 'react';

import type {
  MapIsometricRotationStep,
  MapProjectionMode,
} from '@/types/gameplay';
import type { IBoardSize } from '@/utils/gameplay/boardShape';

import {
  homeHeading,
  mapDirections,
  normalizeRotationStep,
  type IBoardDirections,
} from './projection';
import { useFlatProjection, useTabletopProjection } from './TabletopContext';

// Menus are siblings of the board. Only directional controls subscribe to
// the camera, so turning Orbit doesn't rerender the terrain or the battle.
/** The board of the battle, which says what its facings are called. */
const NamedBoard = createContext<IBoardSize | undefined>(undefined);
export const useNamedBoard = (): IBoardSize | undefined =>
  useContext(NamedBoard);

/** How far the camera is turned from how the board opens: what people are told. */
export function useTurnFromHome(
  step: MapIsometricRotationStep,
): MapIsometricRotationStep {
  const size = useNamedBoard();
  return normalizeRotationStep(step - (size ? homeHeading(size) : 0));
}

const Directions = createContext<IBoardDirections | null>(null);
export const PublishBoardDirections = createContext<
  ((view: IBoardDirections) => void) | undefined
>(undefined);

export function BoardDirectionsProvider({
  size,
  children,
}: React.PropsWithChildren<{
  readonly size?: IBoardSize;
}>): React.ReactElement {
  const [view, publish] = useState<IBoardDirections | null>(null);
  return (
    <PublishBoardDirections.Provider value={publish}>
      <NamedBoard.Provider value={size}>
        <Directions.Provider value={view}>{children}</Directions.Provider>
      </NamedBoard.Provider>
    </PublishBoardDirections.Provider>
  );
}

export function useMapDirections(
  mode: MapProjectionMode,
  step: number,
  overridden: boolean,
): void {
  const publish = useContext(PublishBoardDirections);
  useLayoutEffect(() => {
    if (!overridden) publish?.(mapDirections(mode, step));
  }, [mode, step, overridden, publish]);
}

export function useBoardDirections(): IBoardDirections {
  const view = useContext(Directions);
  const tabletop = useTabletopProjection();
  const flat = useFlatProjection();
  return (
    view ??
    (tabletop
      ? mapDirections('tabletop', tabletop.rotationStep)
      : mapDirections('topDown', flat?.rotationStep))
  );
}
