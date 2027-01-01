/**
 * In the compact tabletop view a cell's
 * reach price ("R8") was painted on the drafted route shaft and under the
 * waypoint marker. Per-leg chips, the pivot price and the route total own the
 * route's prices, so a reach total there reads as a second, conflicting
 * price. Cells off the route keep their prices and every cell stays clickable.
 */
import { fireEvent, render, screen } from '@testing-library/react';

import type {
  IHexCoordinate,
  ILocomotionLeg,
  IMovementRangeHex,
} from '@/types/gameplay';

import {
  showTipBadge,
  waypointRouteTotalLabel,
} from '@/components/gameplay/overlays/waypointBadge';
import { Facing, MovementType } from '@/types/gameplay';
import { hexagonOf } from '@/utils/gameplay/boardShape';

import { HexMapDisplay } from '../HexMapDisplay';
import { makeToken } from './HexMapDisplay.combatProjection.test-helpers';

function reach(q: number, r: number, mpCost: number): IMovementRangeHex {
  return {
    hex: { q, r },
    mpCost,
    terrainCost: 1,
    turningCost: 0,
    reachable: true,
    movementType: MovementType.Run,
    heatGenerated: 2,
  };
}

const shaft = reach(0, -1, 4);
const tip = reach(0, -2, 8);
const offRoute = [reach(1, -1, 6), reach(-1, 0, 4)];
const draft: ILocomotionLeg = {
  from: { hex: { q: 0, r: 0 }, facingChange: 0 },
  to: { hex: tip.hex, facingChange: 1 },
  path: [shaft.hex, tip.hex],
  mpCost: 8,
};

function mount(onHexClick: (hex: IHexCoordinate) => void) {
  render(
    <HexMapDisplay
      size={hexagonOf(3)}
      projectionMode="tabletop"
      tokens={[
        makeToken({
          unitId: 'argus',
          isSelected: true,
          position: { q: 0, r: 0 },
        }),
      ]}
      selectedHex={null}
      movementRange={[shaft, tip, ...offRoute]}
      waypoints={{
        legs: [draft],
        routeTotal: { mode: MovementType.Run, mp: 9 },
      }}
      onHexClick={onHexClick}
    />,
  );
}

it('calls a route walked backwards by the name of its order', () => {
  const total = { mode: MovementType.Walk, mp: 1 };
  expect(waypointRouteTotalLabel(total)).toBe('Walk total 1 MP');
  expect(waypointRouteTotalLabel({ ...total, backward: true })).toBe(
    'Walk Backwards total 1 MP',
  );
  // The summary beside Lock In does not say it, so the board still does.
  const path: Parameters<typeof showTipBadge>[0] = {
    legs: [draft],
    zoom: 1,
    totalInSummary: true,
  };
  const facing = Facing.North;
  expect(showTipBadge({ ...path, routeTotal: { ...total, facing } })).toBe(
    false,
  );
  expect(
    showTipBadge({ ...path, routeTotal: { ...total, facing, backward: true } }),
  ).toBe(true);
});

describe('Tabletop reach prices on a drafted route', () => {
  it('clears the sight area of reach chips, keeping the route cost and price descriptions', () => {
    const onClick = jest.fn();
    mount(onClick);
    const button = screen.getByTestId('overlay-toggle-los');
    fireEvent.click(button);
    expect(screen.getByTestId('los-area')).toBeInTheDocument();
    expect(screen.queryAllByTestId(/^hex-movement-badge-/)).toHaveLength(0);
    expect(screen.getByTestId('waypoint-route-total')).toHaveTextContent(
      'Run total 9 MP',
    );
    const hex = screen.getByTestId('hex-1--1');
    expect(hex).toHaveAccessibleName(/run reachable: 6 MP/i);
    fireEvent.click(hex);
    expect(onClick).toHaveBeenCalledWith({ q: 1, r: -1 });
    fireEvent.click(button);
    expect(screen.getByTestId('hex-movement-badge-1--1')).toBeInTheDocument();
  });

  it('hides prices along the route and keeps all hexes interactive', () => {
    const onHexClick = jest.fn();
    mount(onHexClick);
    // The route keeps its own prices.
    expect(screen.getByTestId('waypoint-route-total')).toHaveTextContent(
      'Run total 9 MP',
    );
    expect(screen.getByTestId('pivot-indicator-0--2')).toBeInTheDocument();

    // No reach total on the shaft or under the waypoint marker.
    expect(screen.queryByTestId('hex-movement-badge-0--1')).toBeNull();
    expect(screen.queryByTestId('hex-movement-badge-0--2')).toBeNull();

    // Unobstructed reachable cells keep their compact price.
    for (const cell of offRoute) {
      const badge = screen.getByTestId(
        `hex-movement-badge-${cell.hex.q}-${cell.hex.r}`,
      );
      expect(badge.querySelector('text')).toHaveTextContent(`R${cell.mpCost}`);
    }

    // Route and off-route cells still own their hit path and description.
    for (const cell of [shaft, tip, ...offRoute]) {
      const hex = screen.getByTestId(`hex-${cell.hex.q}-${cell.hex.r}`);
      expect(hex).toHaveAccessibleName(
        new RegExp(`run reachable: ${cell.mpCost} MP`, 'i'),
      );
      fireEvent.click(hex);
      expect(onHexClick).toHaveBeenLastCalledWith(cell.hex);
    }
  });
});

it.each([true, false])(
  'clears crossed prices on a visible trace (pending %s) and restores them when it leaves',
  (pending) => {
    const onHexClick = jest.fn();
    const trace = {
      id: 'actor',
      friendly: true,
      draft: pending,
      jumping: false,
      path: [draft.from.hex, shaft.hex, tip.hex],
    };
    const view = (visible: boolean) => (
      <HexMapDisplay
        size={hexagonOf(3)}
        projectionMode="tabletop"
        tokens={[]}
        selectedHex={null}
        movementRange={[shaft, tip, ...offRoute]}
        movementTraces={visible ? [trace] : []}
        hoverMpCost={pending && visible ? 9 : undefined}
        onHexClick={onHexClick}
      />
    );
    const { rerender } = render(view(true));
    const cell = screen.getByTestId('hex-0--1');
    expect(cell).toHaveAccessibleName(/run reachable: 4 MP/i);
    fireEvent.click(cell);
    expect(onHexClick).toHaveBeenCalledWith(shaft.hex);
    expect(screen.getByTestId('hex-movement-badge-1--1')).toBeInTheDocument();
    if (pending) {
      fireEvent.mouseEnter(screen.getByTestId('hex-0--2'));
      expect(screen.queryByTestId('hex-movement-badge-0--2')).toBeNull();
      const total = screen.getByTestId('hex-mp-badge-0--2');
      expect(total).toHaveAccessibleName(/path preview: 9 MP/i);
      expect(total.querySelector('text')).toHaveTextContent('R9');
      expect(
        Number(total.querySelector('text')?.getAttribute('font-size')),
      ).toBeGreaterThanOrEqual(12);
      expect(total.querySelector('rect')).toHaveAttribute('y', '-7');
    }
    expect(screen.queryByTestId('hex-movement-badge-0--1')).toBeNull();
    rerender(view(false));
    expect(screen.getByTestId('hex-movement-badge-0--1')).toHaveTextContent(
      'R4',
    );
    expect(screen.getByTestId('hex-movement-badge-0--2')).toHaveTextContent(
      'R8',
    );
  },
);
