/** A stored map with water where units usually start, and who starts in it. */
import type { IGameCreatedPayload, IGameEvent } from '@/types/gameplay';

import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { readBattleDeployment } from '@/utils/gameplay/deployPlacement';
import { coordToKey } from '@/utils/gameplay/hexMath';

import { savedValley } from './savedValley';

/** A valley of radius 12 with water on the player's first two start hexes. */
export const wetValley = () => savedValley(12, 12);

/** The ids of the units whose battle opens with them in water. */
export function wetStarts(events: readonly IGameEvent[]): readonly string[] {
  const opening = events[0]!.payload as IGameCreatedPayload;
  const water = new Set(
    opening.hexTerrain
      ?.filter(({ features }) =>
        features.some(({ type }) => type === TerrainType.Water),
      )
      .map(({ coordinate }) => coordToKey(coordinate)),
  );
  const { placements } = readBattleDeployment(opening);
  return opening.units
    .filter((_, index) => water.has(coordToKey(placements[index]!.position)))
    .map(({ id }) => id);
}
