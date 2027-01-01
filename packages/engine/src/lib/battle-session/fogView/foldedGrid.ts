/**
 * The board as it was after a folded event, from the record alone. Woods burn
 * and buildings fall: judged by today's board, an old event would show a unit
 * that was hidden at the time.
 */
import type {
  IGameCreatedPayload,
  IGameState,
  IHexGrid,
} from '@/types/gameplay';

import { copySessionGrid, openingGrid } from '@/utils/gameplay/sessionTerrain';
import { applyTerrainOverridesToGrid } from '@/utils/gameplay/terrainState';

export class FoldedGrid {
  private opening: IHexGrid | null = null;
  private grid: IHexGrid | null = null;
  private overrides: IGameState['terrainOverrides'];

  public at(
    opening: IGameCreatedPayload,
    { terrainOverrides }: IGameState,
  ): IHexGrid {
    this.opening ??= openingGrid(opening);
    if (!this.grid || this.overrides !== terrainOverrides) {
      this.grid = applyTerrainOverridesToGrid(
        copySessionGrid(this.opening),
        terrainOverrides,
      );
      this.overrides = terrainOverrides;
    }
    return this.grid;
  }
}
