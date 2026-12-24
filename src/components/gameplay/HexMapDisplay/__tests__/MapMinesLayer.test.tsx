/** Only a field that went off reaches the map; the rest stays unknown. */
import { render, screen } from '@testing-library/react';

import type { IGameState } from '@/types/gameplay';

import { createInitialGameState } from '@/utils/gameplay/gameState';
import { applyMinefieldChanged } from '@/utils/gameplay/gameState/terrainReducer';
import { minefieldAfterDetonation } from '@/utils/gameplay/minefields/mineState';

import { HexMapDisplay } from '../HexMapDisplay';

const HERE = { q: 1, r: 0 };

function laid(density: number | undefined): IGameState {
  const field = { damagePerLeg: 0, density, hidden: true } as const;
  return {
    ...createInitialGameState('mines'),
    minefields: { '1,0': field, '0,1': field },
  };
}

/** The field at HERE goes off, on dice that never thin it. */
function goesOff(state: IGameState): IGameState {
  const change = minefieldAfterDetonation({
    unitId: 'walker',
    coord: HERE,
    minefield: state.minefields!['1,0'],
    d6Roller: () => 1,
  });
  if (!change) throw new Error('Expected the field to change');
  return applyMinefieldChanged(state, change);
}

const board = (state: IGameState) =>
  render(
    <HexMapDisplay
      radius={2}
      tokens={[]}
      selectedHex={null}
      combatState={state}
    />,
  );

it('says nothing of a field nobody has found', () => {
  const { container } = board(laid(10));
  expect(screen.queryByTestId('map-mines-layer')).toBeNull();
  expect(container.innerHTML).not.toMatch(/minefield/i);
});

it('draws a field that went off with its density, and no other', () => {
  board(goesOff(laid(10)));
  expect(screen.getByTestId('map-mine-1,0')).toHaveTextContent('10');
  expect(screen.queryByTestId('map-mine-0,1')).toBeNull();
});

it('draws no field that is spent', () => {
  board(goesOff(laid(undefined)));
  expect(screen.queryByTestId('map-mines-layer')).toBeNull();
});
