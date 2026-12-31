/** One local clip for the roads, lighting and relief of all raised tiles.
 * The terrain's board-space materials live in TerrainSymbolDefs.
 * @spec docs/features/playing-a-battle.md
 */
import React from 'react';

import { hexPath } from '../HexMapDisplay/renderHelpers';

export const TABLETOP_TILE_CLIP_ID = 'tabletop-tile-clip';

export function TabletopTileDefs(): React.ReactElement {
  return (
    <clipPath id={TABLETOP_TILE_CLIP_ID} clipPathUnits="userSpaceOnUse">
      <path d={hexPath(0, 0)} />
    </clipPath>
  );
}
