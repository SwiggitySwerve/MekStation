import type { IHexGrid, IHex } from '@/types/gameplay/HexGridInterfaces';

import { MovementType } from '@/types/gameplay';
import { TerrainType } from '@/types/gameplay/TerrainTypes';

import type { ISpotterCandidate, IIndirectFireRequest } from '../indirectFire';

import { makeHex } from './testHex.test-helpers';

export function makeSpotter(
  overrides: Partial<ISpotterCandidate> = {},
): ISpotterCandidate {
  return {
    entityId: 'spotter-1',
    teamId: 'team-A',
    position: { q: 2, r: 0 },
    movementType: MovementType.Stationary,
    isOperational: true,
    ...overrides,
  };
}

export function makeClearGrid(): IHexGrid {
  const hexes = new Map<string, IHex>();
  for (let q = -5; q <= 10; q++) {
    for (let r = -5; r <= 10; r++) {
      hexes.set(`${q},${r}`, makeHex(q, r));
    }
  }
  return { config: { radius: 10 }, hexes };
}

/** Grid with cumulative woods density blocking LOS from (0,0) to (5,0). */
export function makeBlockedGrid(): IHexGrid {
  const grid = makeClearGrid();
  grid.hexes.set('2,0', makeHex(2, 0, TerrainType.LightWoods));
  grid.hexes.set('3,0', makeHex(3, 0, TerrainType.HeavyWoods));
  return grid;
}

export function makeRequest(
  overrides: Partial<IIndirectFireRequest> = {},
): IIndirectFireRequest {
  return {
    attackerEntityId: 'attacker-1',
    attackerTeamId: 'team-A',
    targetPosition: { q: 5, r: 0 },
    weaponId: 'lrm-15',
    attackerHasLOS: false,
    spotterCandidates: [makeSpotter()],
    grid: makeClearGrid(),
    ...overrides,
  };
}
