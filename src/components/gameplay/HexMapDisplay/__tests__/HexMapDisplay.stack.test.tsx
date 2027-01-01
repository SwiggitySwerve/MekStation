/** Units that share a hex: each is drawn, counted and picked on its own. */
import '@testing-library/jest-dom';
import { fireEvent, render, screen, within } from '@testing-library/react';

import type { IUnitToken } from '@/types/gameplay';

import { Facing, GameSide, TokenUnitType } from '@/types/gameplay';
import { hexagonOf } from '@/utils/gameplay/boardShape';

import {
  buildBoard3D,
  buildTokens3D,
} from '../../BattleView3D/battleView3d.model';
import { HexMapDisplay } from '../HexMapDisplay';

const HERE = { q: 0, r: -1 };
const token = (unitId: string, patch: Partial<IUnitToken> = {}): IUnitToken =>
  ({
    unitId,
    name: `Unit ${unitId}`,
    designation: unitId,
    side: GameSide.Player,
    unitType: TokenUnitType.Mech,
    position: HERE,
    facing: Facing.North,
    isSelected: false,
    isValidTarget: false,
    isDestroyed: false,
    ...patch,
  }) as IUnitToken;
const stack = [
  token('a'),
  token('b', { unitType: TokenUnitType.Vehicle } as Partial<IUnitToken>),
  token('foe', {
    side: GameSide.Opponent,
    unitType: TokenUnitType.Vehicle,
  } as Partial<IUnitToken>),
];
const hidden = token('spy', { side: GameSide.Opponent, fogStatus: 'hidden' });

function mount(
  tokens: readonly IUnitToken[],
  projectionMode: 'topDown' | 'tabletop',
) {
  const onTokenClick = jest.fn();
  const onMapMenu = jest.fn();
  render(
    <HexMapDisplay
      projectionMode={projectionMode}
      size={hexagonOf(2)}
      selectedHex={null}
      tokens={tokens}
      hexTerrain={[]}
      onHexClick={jest.fn()}
      onTokenClick={onTokenClick}
      onMapMenu={onMapMenu}
    />,
  );
  return { onTokenClick, onMapMenu, grid: screen.getByTestId('hex-grid') };
}
const placed = (id: string) =>
  screen.getByTestId(`unit-token-${id}`).getAttribute('transform');

describe.each(['topDown', 'tabletop'] as const)('%s map', (mode) => {
  it('gives every unit of a stack its own place and shows how many', () => {
    const { onTokenClick } = mount(stack, mode);
    expect(new Set(['a', 'b', 'foe'].map(placed)).size).toBe(3);
    expect(screen.getByTestId('hex-stack-0,-1')).toHaveTextContent('3');
    for (const id of ['a', 'b', 'foe']) {
      const unit = within(screen.getByTestId(`unit-token-${id}`));
      fireEvent.click(unit.getByTestId('unit-pick-area'));
      expect(onTokenClick).toHaveBeenLastCalledWith(id);
    }
  });

  it('leaves a unit alone in its hex at the centre, over a wreck', () => {
    mount([token('a'), token('b', { isDestroyed: true })], mode);
    expect(placed('a')).toMatch(/scale\(1\)$/);
    expect(screen.queryByTestId('hex-stack-badges')).toBeNull();
  });

  it('does not give away a unit the viewer cannot see', () => {
    mount([token('a'), hidden], mode);
    expect(placed('a')).toMatch(/scale\(1\)$/);
    expect(screen.queryByTestId('hex-stack-badges')).toBeNull();
  });

  it('opens the orders menu for the unit under the pointer', () => {
    const { onMapMenu } = mount(stack, mode);
    fireEvent.contextMenu(screen.getByTestId('unit-token-foe'));
    expect(onMapMenu).toHaveBeenLastCalledWith(
      expect.objectContaining({ unitId: 'foe', unitIds: ['a', 'b', 'foe'] }),
    );
  });
});

it('names the whole stack at the keyboard cursor, and Enter steps through it', () => {
  const { grid, onTokenClick } = mount(stack, 'tabletop');
  grid.focus();
  fireEvent.keyDown(grid, { key: 'ArrowUp' });
  fireEvent.keyDown(grid, { key: 'ArrowUp' });
  fireEvent.keyDown(grid, { key: 'ArrowDown' });
  expect(
    screen.getByText(/3 units: Unit a, Unit b, Unit foe/),
  ).toBeInTheDocument();
  for (const id of ['a', 'b', 'foe', 'a']) {
    fireEvent.keyDown(grid, { key: 'Enter' });
    expect(onTokenClick).toHaveBeenLastCalledWith(id);
    expect(screen.getByText(new RegExp(`Unit ${id} selected`))).toBeVisible();
  }
});

it('places the units of a stack apart in the 3D view too', () => {
  const units = buildTokens3D(stack, buildBoard3D(2, []));
  expect(new Set(units.map(({ world }) => `${world.x},${world.z}`)).size).toBe(
    3,
  );
});
