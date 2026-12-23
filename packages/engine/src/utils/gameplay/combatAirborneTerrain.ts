import type { IGameSession, IHexCoordinate } from '@/types/gameplay';
import type { ITerrainFeature } from '@/types/gameplay/TerrainTypes';

import { coordToKey } from './hexMath';
import { initialSessionTerrain } from './sessionTerrain';
import { terrainFeaturesFromString } from './terrainEncoding';

/** Read existing replayable terrain without adding a parallel terrain state. */
export function airborneTerrainFeaturesFromSession(
  session: Pick<IGameSession, 'events' | 'currentState'>,
  position: IHexCoordinate,
): readonly ITerrainFeature[] {
  const changed = session.currentState.terrainOverrides?.[coordToKey(position)];
  if (changed) return terrainFeaturesFromString(changed.terrain);
  return (
    initialSessionTerrain(session)?.find(
      (hex) =>
        hex.coordinate.q === position.q && hex.coordinate.r === position.r,
    )?.features ?? []
  );
}
