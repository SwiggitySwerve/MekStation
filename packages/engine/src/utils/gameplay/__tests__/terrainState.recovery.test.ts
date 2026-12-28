import { GamePhase, GameStatus, TerrainType } from '@/types/gameplay';
import { createInitialGameState } from '@/utils/gameplay/gameState/initialization';
import { applyTerrainChanged } from '@/utils/gameplay/gameState/terrainReducer';
import { applyTerrainOverridesToGrid } from '@/utils/gameplay/terrainState';

import { makeGrid } from './terrainState.recovery.test-helpers';

describe('applyTerrainOverridesToGrid direct semantics', () => {
  it('preserves base elevation when an override omits elevation', () => {
    const grid = makeGrid(3, [
      { coord: { q: 1, r: 0 }, elevation: 1, terrain: TerrainType.Clear },
      { coord: { q: 0, r: 1 }, elevation: 2, terrain: TerrainType.Clear },
      { coord: { q: -1, r: 1 }, elevation: -1, terrain: TerrainType.Water },
    ]);

    applyTerrainOverridesToGrid(grid, {
      '1,0': {
        hex: { q: 1, r: 0 },
        terrain: TerrainType.Rough,
        reason: 'battlefield_wreckage',
      },
      '0,1': {
        hex: { q: 0, r: 1 },
        terrain: TerrainType.Rubble,
        reason: 'damageable_cover_hit',
      },
      '-1,1': {
        hex: { q: -1, r: 1 },
        terrain: TerrainType.Rough,
        reason: 'battlefield_wreckage',
      },
    });

    expect(grid.hexes.get('1,0')).toMatchObject({
      terrain: TerrainType.Rough,
      elevation: 1,
    });
    expect(grid.hexes.get('0,1')).toMatchObject({
      terrain: TerrainType.Rubble,
      elevation: 2,
    });
    expect(grid.hexes.get('-1,1')).toMatchObject({
      terrain: TerrainType.Rough,
      elevation: -1,
    });
  });

  it('lowers base elevation to 0 when an override explicitly sets elevation 0', () => {
    const grid = makeGrid(3, [
      { coord: { q: 1, r: 0 }, elevation: 1, terrain: TerrainType.Building },
      { coord: { q: 0, r: 1 }, elevation: 3, terrain: TerrainType.Building },
    ]);

    applyTerrainOverridesToGrid(grid, {
      '1,0': {
        hex: { q: 1, r: 0 },
        terrain: TerrainType.Rubble,
        elevation: 0,
        reason: 'damageable_cover_hit',
      },
      '0,1': {
        hex: { q: 0, r: 1 },
        terrain: TerrainType.Clear,
        elevation: 0,
        reason: 'damageable_cover_hit',
      },
    });

    expect(grid.hexes.get('1,0')).toMatchObject({
      terrain: TerrainType.Rubble,
      elevation: 0,
    });
    expect(grid.hexes.get('0,1')).toMatchObject({
      terrain: TerrainType.Clear,
      elevation: 0,
    });
  });

  it('preserves a previous explicit 0 override after a subsequent partial TerrainChanged', () => {
    const grid = makeGrid(3, [
      { coord: { q: 1, r: 0 }, elevation: 2, terrain: TerrainType.Building },
    ]);
    const initialState = {
      ...createInitialGameState('grid-seq'),
      status: GameStatus.Active,
      turn: 1,
      phase: GamePhase.WeaponAttack,
    };

    const loweredState = applyTerrainChanged(initialState, {
      hex: { q: 1, r: 0 },
      terrain: TerrainType.Rubble,
      elevation: 0,
      reason: 'damageable_cover_hit',
    });
    const partialFollowupState = applyTerrainChanged(loweredState, {
      hex: { q: 1, r: 0 },
      terrain: TerrainType.Rough,
      reason: 'battlefield_wreckage',
    });

    applyTerrainOverridesToGrid(grid, partialFollowupState.terrainOverrides);
    expect(grid.hexes.get('1,0')).toMatchObject({
      terrain: TerrainType.Rough,
      elevation: 0,
    });
  });
});
