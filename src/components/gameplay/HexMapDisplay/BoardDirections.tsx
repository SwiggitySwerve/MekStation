import React, {
  createContext,
  useContext,
  useLayoutEffect,
  useState,
} from 'react';

import type { MapProjectionMode } from '@/types/gameplay';

import { mapDirections, type IBoardDirections } from './projection';
import { useTabletopProjection } from './TabletopContext';

// Menus are siblings of the board. Only directional controls subscribe to
// the camera, so turning Orbit doesn't rerender the terrain or the battle.
const Directions = createContext<IBoardDirections | null>(null);
export const PublishBoardDirections = createContext<
  ((view: IBoardDirections) => void) | undefined
>(undefined);

export function BoardDirectionsProvider({
  children,
}: React.PropsWithChildren): React.ReactElement {
  const [view, publish] = useState<IBoardDirections | null>(null);
  return (
    <PublishBoardDirections.Provider value={publish}>
      <Directions.Provider value={view}>{children}</Directions.Provider>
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
  return (
    view ??
    mapDirections(tabletop ? 'tabletop' : 'topDown', tabletop?.rotationStep)
  );
}
