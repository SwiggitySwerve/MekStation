/** The map draws live fields that are open or that the viewer's side found. */
import { render, screen } from '@testing-library/react';

import { GameSide, type IGameState } from '@/types/gameplay';
import { hexagonOf } from '@/utils/gameplay/boardShape';
import { createInitialGameState } from '@/utils/gameplay/gameState';
import { applyMinefieldChanged } from '@/utils/gameplay/gameState/terrainReducer';
import { minefieldAfterDetonation } from '@/utils/gameplay/minefields/mineState';

import { HexMapDisplay } from '../HexMapDisplay';
import { MapMinesLayer } from '../MapMinesLayer';
import { TabletopScaleContext } from '../TabletopContext';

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
      size={hexagonOf(2)}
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
  const mine = screen.getByTestId('map-mine-1,0');
  expect(mine).toHaveTextContent(/^10$/);
  // The mine of the log and the map key, not the warning triangle.
  expect(mine.querySelector('[data-icon-name="mine"]')).not.toBeNull();
  expect(screen.queryByTestId('map-mine-0,1')).toBeNull();
});

it('draws no field that is spent', () => {
  board(goesOff(laid(undefined)));
  expect(screen.queryByTestId('map-mines-layer')).toBeNull();
});

it('keeps the mine at a readable size at every zoom of the board', () => {
  const minefields = { '1,0': { damagePerLeg: 0, density: 10 } };
  const at = (scale: number) => {
    const { container, unmount } = render(
      <TabletopScaleContext.Provider value={scale}>
        <svg>
          <MapMinesLayer minefields={minefields} />
        </svg>
      </TabletopScaleContext.Provider>,
    );
    const icon = container.querySelector('[data-icon-name="mine"]')!;
    const factor = Number(
      /scale\(([\d.]+)\)/.exec(
        icon.parentElement!.getAttribute('transform')!,
      )![1],
    );
    const text = container.textContent;
    unmount();
    return { pixels: 24 * factor * scale, text };
  };
  for (const scale of [0.1, 0.3, 0.5, 1, 3]) {
    expect(at(scale).pixels).toBeGreaterThanOrEqual(19.99);
    expect(at(scale).pixels).toBeLessThanOrEqual(36.01);
  }
  // A small hex has room for the icon alone.
  expect(at(0.3).text).toBe('');
  expect(at(1).text).toBe('10');
});

it('draws a field for the side that found it, and for nobody else', () => {
  const { minefields } = laid(10);
  const found = {
    ...minefields,
    '1,0': { ...minefields!['1,0'], detectedBySides: [GameSide.Opponent] },
  };
  const { rerender } = render(
    <MapMinesLayer minefields={found} side={GameSide.Opponent} />,
  );
  expect(screen.getByTestId('map-mine-1,0')).toBeInTheDocument();
  expect(screen.queryByTestId('map-mine-0,1')).toBeNull();
  for (const side of [GameSide.Player, undefined]) {
    rerender(<MapMinesLayer minefields={found} side={side} />);
    expect(screen.queryByTestId('map-mines-layer')).toBeNull();
  }
});
