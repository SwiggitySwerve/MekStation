import { act } from '@testing-library/react';

import type { IHexTerrain, ILocomotionLeg } from '@/types/gameplay';

import {
  Facing,
  GamePhase,
  MovementType,
  TerrainType,
  TokenUnitType,
} from '@/types/gameplay';
import { hexagonOf } from '@/utils/gameplay/boardShape';

import {
  fireEvent,
  GameSide,
  HexMapDisplay,
  makeAerospaceCombatState,
  makeCombatState,
  makeToken,
  render,
  screen,
} from './HexMapDisplay.combatProjection.test-helpers';

const start = { q: 0, r: 0 };
// A straight run due north still crosses the ridge on a divided sight line.
const tip = { q: 1, r: -2 };
const pilot = makeToken({
  unitId: 'pilot',
  isSelected: true,
  position: start,
  facing: Facing.North,
});
const state = {
  ...makeCombatState({ pilot: { side: GameSide.Player, position: start } }),
  phase: GamePhase.Movement,
};
const leg: ILocomotionLeg = {
  from: { hex: start, facingChange: 0 },
  to: { hex: tip, facingChange: 1 },
  path: [{ q: 0, r: -1 }, tip],
  mpCost: 3,
};
const terrain: IHexTerrain[] = [
  { coordinate: { q: 1, r: 0 }, elevation: 5, features: [] },
  {
    coordinate: { q: -1, r: 0 },
    elevation: 0,
    features: [{ type: TerrainType.LightWoods, level: 1 }],
  },
];
const props = {
  size: hexagonOf(3),
  tokens: [pilot],
  selectedHex: null,
  combatState: state,
  hexTerrain: terrain,
};
const setSight = () =>
  fireEvent.click(screen.getByTestId('overlay-toggle-los'));
const visible = (key: string) => screen.queryByTestId('sight-hex-' + key);
const area = () => screen.getByTestId('los-area');

describe('Sight while plotting a move', () => {
  it('outlines the front arc once in flight and restores cell colours on landing', async () => {
    const flight = (altitude: number) => (
      <HexMapDisplay
        {...props}
        tokens={[{ ...pilot, unitType: TokenUnitType.Aerospace, altitude }]}
        combatState={{
          ...makeCombatState({
            pilot: {
              side: GameSide.Player,
              position: start,
              combatState: {
                kind: 'aero',
                state: makeAerospaceCombatState(altitude),
              },
            },
          }),
          phase: GamePhase.Movement,
        }}
      />
    );
    const view = render(flight(5));
    expect(
      screen
        .getByTestId('front-arc-edge')
        .querySelector('path')
        ?.getAttribute('d'),
    ).toMatch(/^M/);
    expect(screen.queryAllByTestId(/^firing-arc-fill-/)).toHaveLength(0);
    expect(
      screen.getAllByTestId(/^firing-arc-shape-front-/).length,
    ).toBeGreaterThan(0);
    await act(async () => view.rerender(flight(0)));
    expect(screen.queryByTestId('front-arc-edge')).toBeNull();
    expect(screen.getByTestId('firing-arc-fill-0,-1')).toBeInTheDocument();
  });

  it('shows clear and partial areas without an aim tap, leaves blocked ground blank and never pins a line', () => {
    const click = jest.fn();
    render(<HexMapDisplay {...props} onHexClick={click} />);
    expect(screen.queryByTestId('los-area')).toBeNull();
    setSight();
    expect(area()).toHaveAttribute('data-origin', '0,0');
    expect(area()).toHaveAttribute('pointer-events', 'none');
    expect(visible('0,0')).toBeNull();
    expect(visible('0,2')).toHaveAttribute('data-sight', 'clear');
    expect(visible('-2,0')).toHaveAttribute('data-sight', 'partial');
    expect(visible('2,0')).toBeNull();
    expect(visible('-2,0')?.getAttribute('fill')).not.toBe(
      visible('0,2')?.getAttribute('fill'),
    );
    const hex = screen.getByTestId('hex-2-0');
    fireEvent.mouseEnter(hex);
    expect(screen.queryByTestId('los-line')).toBeNull();
    fireEvent.click(hex);
    expect(click).toHaveBeenCalledWith({ q: 2, r: 0 });
    expect(area()).toHaveAttribute('data-origin', '0,0');
    setSight();
    expect(screen.queryByTestId('los-area')).toBeNull();
  });
  it('moves to the route tip, keeps the same area on a pivot, then restores the actual origin on undo', () => {
    const move = (facing: Facing) => (
      <HexMapDisplay
        {...props}
        waypoints={{
          legs: [leg],
          routeTotal: { mode: MovementType.Run, mp: 3, facing },
        }}
      />
    );
    const view = render(<HexMapDisplay {...props} selectedHex={tip} />);
    setSight();
    expect(area()).toHaveAttribute('data-origin', '0,0');
    expect(visible('2,0')).toBeNull();
    view.rerender(move(Facing.North));
    expect(area()).toHaveAttribute('data-origin', '1,-2');
    expect(visible('2,0')).toHaveAttribute('data-sight', 'clear');
    expect(visible('1,-2')).toBeNull();
    const shape = area().innerHTML;
    const fill = visible('2,0');
    const arc = screen.getByTestId('firing-arc-overlay');
    expect(arc).toHaveAttribute('data-origin', '1,-2');
    const before = screen.getByTestId('front-arc-edge').innerHTML;
    view.rerender(move(Facing.South));
    expect(screen.getByTestId('front-arc-edge').innerHTML).not.toBe(before);
    expect(area().innerHTML).toBe(shape);
    expect(visible('2,0')).toBe(fill);
    view.rerender(<HexMapDisplay {...props} />);
    expect(area()).toHaveAttribute('data-origin', '0,0');
    expect(visible('2,0')).toBeNull();
  });
  it('uses accepted solo destinations and leaves unrelated selection alone', () => {
    const { combatState: _state, ...solo } = props;
    const view = render(
      <HexMapDisplay {...solo} selectedHex={tip} draftFacing={Facing.North} />,
    );
    setSight();
    expect(area()).toHaveAttribute('data-origin', '1,-2');
    view.rerender(<HexMapDisplay {...solo} selectedHex={tip} />);
    expect(screen.queryByTestId('los-area')).toBeNull();
  });
  it('never draws a visibility field from an enemy, stale, missing or destroyed unit', () => {
    const view = render(<HexMapDisplay {...props} />);
    setSight();
    expect(area()).toBeInTheDocument();
    for (const token of [
      makeToken({ ...pilot, side: GameSide.Opponent }),
      makeToken({ ...pilot, fogStatus: 'lastKnown', lastKnownPosition: tip }),
      makeToken({ ...pilot, fogStatus: 'hidden' }),
      makeToken({ ...pilot, isDestroyed: true }),
      makeToken({ ...pilot, isSelected: false }),
    ]) {
      view.rerender(<HexMapDisplay {...props} tokens={[token]} />);
      expect(screen.queryByTestId('los-area')).toBeNull();
    }
  });
  it('shows only signed differences from the actual unit level and the normal terrain cost', () => {
    const ground: IHexTerrain[] = [
      { coordinate: start, elevation: 2, features: [] },
      { coordinate: { q: 1, r: 0 }, elevation: 2, features: [] },
      {
        coordinate: { q: 0, r: 1 },
        elevation: 3,
        features: [{ type: TerrainType.HeavyWoods, level: 2 }],
      },
    ];
    render(<HexMapDisplay {...props} hexTerrain={ground} selectedHex={tip} />);
    expect(screen.queryByTestId('hex-elevation-label-1-0')).toBeNull();
    expect(
      screen.getByTestId('hex-elevation-label-0-1').querySelector('text'),
    ).toHaveTextContent('+1');
    expect(
      screen.getByTestId('hex-elevation-label-1--1').querySelector('text'),
    ).toHaveTextContent('-2');
    expect(screen.getByTestId('hex-0-1')).toHaveAttribute(
      'data-elevation',
      '3',
    );
    fireEvent.click(screen.getByTestId('overlay-toggle-movement'));
    expect(screen.queryByTestId('movement-cost-overlay-hex-1-0')).toBeNull();
    const woods = screen.getByTestId('movement-cost-overlay-hex-0-1');
    expect(woods).toHaveAttribute('data-terrain-movement-cost', '3');
    expect(woods.querySelector('text')).toHaveTextContent('+2');
  });
});
