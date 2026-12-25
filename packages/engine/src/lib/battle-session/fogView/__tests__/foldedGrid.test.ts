import type { IGameCreatedPayload } from '@/types/gameplay';

import { deriveState } from '@/utils/gameplay/gameState';
import { applyTerrainChanged } from '@/utils/gameplay/gameState/terrainReducer';

import { FoldedGrid } from '../foldedGrid';
import { fogBattle } from './fogBattle.test-helpers';

const [created] = fogBattle();
const opening = created!.payload as IGameCreatedPayload;
const start = deriveState('battle', [created!]);
const RIDGE = { q: 0, r: 0 };

it('gives each moment of the battle its own board', () => {
  const leveled = applyTerrainChanged(start, {
    hex: RIDGE,
    terrain: 'rubble',
    elevation: 0,
    reason: 'weapons_fire',
  });
  const grid = new FoldedGrid();
  const height = (state: typeof start) =>
    grid.at(opening, state).hexes.get('0,0')?.elevation;

  expect(height(start)).toBe(2);
  expect(height(leveled)).toBe(0);
  // The fold goes back when an order is put in its earlier place.
  expect(height(start)).toBe(2);
});
