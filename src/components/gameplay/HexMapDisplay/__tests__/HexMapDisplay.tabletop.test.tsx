import '@testing-library/jest-dom';
import { fireEvent, render, screen, within } from '@testing-library/react';

import type { IHexTerrain, IMechToken } from '@/types/gameplay';

import { Facing, GameSide, TokenUnitType } from '@/types/gameplay';
import { hexagonOf } from '@/utils/gameplay/boardShape';
import { coordToKey } from '@/utils/gameplay/hexMath';

import { HexMapDisplay } from '../HexMapDisplay';
import { generateHexesInRadius } from '../renderHelpers';
import { createTabletopProjection } from '../tabletopProjection';

const own: IMechToken = {
  unitId: 'one',
  name: 'Wolverine WVR-6R',
  designation: 'WW6',
  side: GameSide.Player,
  unitType: TokenUnitType.Mech,
  position: { q: 0, r: 0 },
  facing: Facing.Northeast,
  isSelected: false,
  isValidTarget: false,
  isDestroyed: false,
};
const concealed: IMechToken = {
  ...own,
  unitId: 'other',
  name: 'Classified',
  side: GameSide.Opponent,
  position: { q: -2, r: 1 },
  fogStatus: 'hidden',
};
const ghost: IMechToken = {
  ...concealed,
  unitId: 'stale',
  fogStatus: 'lastKnown',
  lastKnownPosition: { q: 0, r: 1 },
};
const terrain: IHexTerrain[] = [
  { coordinate: own.position, elevation: 3, features: [] },
  { coordinate: { q: 0, r: 1 }, elevation: -2, features: [] },
];

function mount() {
  const onHexClick = jest.fn(),
    onTokenClick = jest.fn(),
    onHexHover = jest.fn();
  render(
    <HexMapDisplay
      projectionMode="tabletop"
      size={hexagonOf(2)}
      selectedHex={null}
      tokens={[own, concealed, ghost]}
      hexTerrain={terrain}
      onHexClick={onHexClick}
      onTokenClick={onTokenClick}
      onHexHover={onHexHover}
    />,
  );
  return {
    onHexClick,
    onTokenClick,
    onHexHover,
    grid: screen.getByTestId('hex-grid'),
    layer: screen.getByTestId('map-projection-layer'),
  };
}

describe('playable tabletop', () => {
  it('keeps an effect mounted when switching between Tabletop and 2D', () => {
    render(
      <HexMapDisplay
        projectionMode="tabletop"
        size={hexagonOf(2)}
        selectedHex={null}
        tokens={[own]}
        hexTerrain={terrain}
        effectSvgChildren={<g data-testid="current-volley" />}
      />,
    );
    const effect = screen.getByTestId('current-volley');
    fireEvent.click(screen.getByTestId('projection-toggle'));
    expect(screen.queryByTestId('tabletop-labels')).toBeNull();
    expect(screen.getByTestId('current-volley') === effect).toBe(true);
    fireEvent.click(screen.getByTestId('projection-tabletop'));
    expect(screen.getByTestId('tabletop-labels')).toBeInTheDocument();
    expect(screen.getByTestId('current-volley') === effect).toBe(true);
  });

  it('outlines only the hex being explored and clears the outline on exit', () => {
    const { grid } = mount();
    const hover = () => grid.querySelector('[data-map-key="hover"]');
    expect(hover()).toBeNull();
    const cell = screen.getByTestId('hex-1-0');
    fireEvent.mouseEnter(cell);
    expect(hover()).toHaveAttribute('fill', 'none');
    expect(hover()).toHaveAttribute('stroke');
    expect(cell).toContainElement(hover() as SVGElement);
    fireEvent.mouseLeave(cell);
    expect(hover()).toBeNull();
    fireEvent.keyDown(grid, { key: 'ArrowUp' });
    expect(screen.getByTestId('tabletop-keyboard-cursor')).toHaveAttribute(
      'fill',
      'none',
    );
    expect(hover()).toHaveAttribute('fill', 'none');
    fireEvent.keyDown(grid, { key: 'Escape' });
    expect(hover()).toBeNull();
  });

  it('paints the foreground unit above a selected rear base after every camera turn', () => {
    const rear = { ...own, name: 'Atlas AS7-D', isSelected: true };
    const front = {
      ...own,
      unitId: 'two',
      name: 'Marauder MAD-3R',
      position: { q: 0, r: 1 },
    };
    render(
      <HexMapDisplay
        projectionMode="tabletop"
        size={hexagonOf(2)}
        selectedHex={rear.position}
        tokens={[front, rear]}
        hexTerrain={terrain}
      />,
    );
    const grid = screen.getByTestId('hex-grid');
    const lookup = new Map(terrain.map((t) => [coordToKey(t.coordinate), t]));
    const order: string[] = [];
    const expected: string[] = [];
    for (const step of [0, 1, 2, 3, 4, 5] as const) {
      const camera = createTabletopProjection(
        generateHexesInRadius(2),
        lookup,
        step,
      );
      const near =
        camera.screen(front.position).y > camera.screen(rear.position).y
          ? front
          : rear;
      const tokens = within(grid).getAllByTestId(/^unit-token-(one|two)$/);
      expect(tokens).toHaveLength(2);
      order.push(tokens[1].getAttribute('data-testid')!);
      expected.push('unit-token-' + near.unitId);
      fireEvent.keyDown(grid, { key: 'e' });
    }
    expect(order).toEqual(expected);
  });

  it('has one raised tile per real hex, one heading per visible piece and no live metadata for unseen contacts', () => {
    const { layer } = mount();
    expect(
      within(layer).getAllByTestId(/^tabletop-tile--?\d+--?\d+$/),
    ).toHaveLength(19);
    expect(within(layer).getAllByTestId('tabletop-label')).toHaveLength(1);
    expect(within(layer).getByTestId('tabletop-label')).toHaveAccessibleName(
      /Wolverine/i,
    );
    expect(within(layer).queryByTestId('unit-token-other')).toBeNull();
    expect(within(layer).getByTestId('unit-token-stale')).toHaveAttribute(
      'data-token-map-position',
      '0,1',
    );
    expect(layer.outerHTML).not.toContain('Classified');
    expect(within(layer).getByTestId('tabletop-labels')).toHaveAttribute(
      'pointer-events',
      'none',
    );
  });
  it('keeps unseen positions out of the map when changing projections', () => {
    const { layer } = mount();
    for (const projection of ['topDown', 'isometric2d']) {
      fireEvent.click(screen.getByTestId('projection-toggle'));
      expect(layer).toHaveAttribute('data-projection-mode', projection);
      expect(within(layer).queryByTestId('unit-token-other')).toBeNull();
      expect(within(layer).getByTestId('unit-token-stale')).toHaveAttribute(
        'data-token-map-position',
        '0,1',
      );
      expect(layer.outerHTML).not.toContain('Classified');
    }
  });
  it('offers exploration without selection instructions or an Enter action on a read-only board', () => {
    render(
      <HexMapDisplay
        projectionMode="tabletop"
        size={hexagonOf(2)}
        selectedHex={null}
        tokens={[own, concealed, ghost]}
        hexTerrain={terrain}
      />,
    );
    const grid = screen.getByTestId('hex-grid');
    expect(grid).toHaveAttribute(
      'aria-description',
      expect.stringMatching(/Arrow keys.*Q and E/),
    );
    expect(grid.getAttribute('aria-description')).not.toMatch(/Enter|selects/i);
    grid.focus();
    fireEvent.keyDown(grid, { key: 'ArrowDown' });
    expect(screen.getByText(/Hex 0,1\. Elevation -2\./i)).toHaveTextContent(
      /Unknown contact/,
    );
    expect(fireEvent.keyDown(grid, { key: 'Enter' })).toBe(true);
  });
  it('offers the observed contact to keyboard users without announcing its live identity', () => {
    const { grid, onTokenClick } = mount();
    expect(grid.getAttribute('aria-description')).toContain(
      'Enter selects a unit or hex',
    );
    grid.focus();
    fireEvent.keyDown(grid, { key: 'ArrowDown' });
    fireEvent.keyDown(grid, { key: 'Enter' });
    expect(onTokenClick).toHaveBeenCalledWith('stale');
    expect(screen.getByText(/Hex 0,1\. Elevation -2\./i)).toHaveTextContent(
      /Unknown contact/i,
    );
  });
  it('rotates raised tiles, their native pick paths and unit anchors as one board', () => {
    const { grid, layer, onHexClick, onTokenClick } = mount();
    const unit = screen.getByTestId('unit-token-one');
    const cell = screen.getByTestId('hex-0-0');
    const lookup = new Map(terrain.map((t) => [coordToKey(t.coordinate), t]));
    for (const step of [0, 1, 2, 3, 4, 5] as const) {
      const p = createTabletopProjection(
        generateHexesInRadius(2),
        lookup,
        step,
      ).center(own.position);
      expect(layer).toHaveAttribute(
        'data-isometric-rotation-step',
        String(step),
      );
      expect(unit).toHaveAttribute(
        'transform',
        `translate(${p.x}, ${p.y}) scale(1)`,
      );
      fireEvent.click(unit);
      expect(onTokenClick).toHaveBeenLastCalledWith('one');
      fireEvent.click(
        within(cell).getByTestId('tabletop-tile-walls').querySelector('path')!,
      );
      expect(onHexClick).toHaveBeenLastCalledWith(own.position);
      fireEvent.keyDown(grid, { key: 'e' });
    }
    expect(onHexClick).toHaveBeenCalledTimes(6);
    expect(onTokenClick).toHaveBeenCalledTimes(6);
    expect(layer).toHaveAttribute('data-isometric-rotation-step', '0');
  });
  it('lets a focused map inspect and activate an elevated neighbour and cancel without a phase action', () => {
    const { grid, onHexClick, onHexHover } = mount();
    grid.focus();
    fireEvent.keyDown(grid, { key: 'ArrowUp' });
    expect(onHexHover).toHaveBeenLastCalledWith({ q: 0, r: -1 });
    expect(screen.getByTestId('tabletop-keyboard-cursor')).toBeInTheDocument();
    expect(fireEvent.keyDown(grid, { key: 'Enter' })).toBe(false);
    expect(onHexClick).toHaveBeenLastCalledWith({ q: 0, r: -1 });
    fireEvent.keyDown(grid, { key: 'Escape' });
    expect(screen.queryByTestId('tabletop-keyboard-cursor')).toBeNull();
  });
});
