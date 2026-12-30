/**
 * Tests for VehicleToken — rectangular ground/VTOL token.
 *
 * Focuses on behaviours not already exercised by the UnitTokenForType
 * dispatcher suite: motion-type label mapping, turret indicator toggle,
 * independent turret rotation, destroyed overlay, and designation text.
 */

import { render, screen } from '@testing-library/react';
import React from 'react';

import type { IVehicleToken } from '@/types/gameplay';

import {
  TabletopProjectionContext,
  TabletopScaleContext,
} from '@/components/gameplay/HexMapDisplay/TabletopContext';
import { createTabletopProjection } from '@/components/gameplay/HexMapDisplay/tabletopProjection';
import {
  Facing,
  GameSide,
  TokenUnitType,
  VehicleMotionType,
} from '@/types/gameplay';

import { TABLETOP_DEPTH } from '../../HexMapDisplay/projection';
import { miniaturePalette } from '../../sprites/mechMiniatureProfiles';
import { tabletopLabelModelBounds } from '../../tabletop/TabletopLabels.modelBounds';
import { EMPTY_EVENT_STATE } from '../tokenTypes';
import { VehicleToken } from '../VehicleToken';
import { renderInSvg } from './renderInSvg.test-helpers';

function makeVehicleToken(
  overrides: Partial<IVehicleToken> = {},
): IVehicleToken {
  return {
    unitId: 'veh-1',
    name: 'Test Vehicle',
    side: GameSide.Player,
    position: { q: 0, r: 0 },
    facing: Facing.North,
    isSelected: false,
    isValidTarget: false,
    isDestroyed: false,
    designation: 'VEH-1',
    unitType: TokenUnitType.Vehicle,
    vehicleMotionType: VehicleMotionType.Tracked,
    ...overrides,
  };
}

// -----------------------------------------------------------------------------
// Motion-type label mapping (spec §Per-Type Token Rendering)
// -----------------------------------------------------------------------------

describe('VehicleToken motion-type label', () => {
  const cases: Array<[VehicleMotionType, string]> = [
    [VehicleMotionType.Tracked, 'TK'],
    [VehicleMotionType.Wheeled, 'WH'],
    [VehicleMotionType.Hover, 'HV'],
    [VehicleMotionType.VTOL, 'VT'],
    [VehicleMotionType.Naval, 'NV'],
    [VehicleMotionType.WiGE, 'WG'],
  ];

  it.each(cases)(
    'renders "%s" label for motion type %s',
    (motion, expectedLabel) => {
      const token = makeVehicleToken({ vehicleMotionType: motion });
      const { container } = renderInSvg(
        <VehicleToken token={token} eventState={EMPTY_EVENT_STATE} />,
      );

      const texts = Array.from(container.querySelectorAll('text')).map(
        (t) => t.textContent,
      );
      expect(texts).toContain(expectedLabel);
    },
  );

  it('defaults to "TK" when motion type is undefined', () => {
    const token = makeVehicleToken({ vehicleMotionType: undefined });
    const { container } = renderInSvg(
      <VehicleToken token={token} eventState={EMPTY_EVENT_STATE} />,
    );
    const texts = Array.from(container.querySelectorAll('text')).map(
      (t) => t.textContent,
    );
    expect(texts).toContain('TK');
  });
});

describe('VehicleToken altitude badge', () => {
  it.each([
    ['VTOL', VehicleMotionType.VTOL, 3, 'ALT3'],
    ['WiGE', VehicleMotionType.WiGE, 2, 'ALT2'],
  ])(
    'renders %s altitude as a visible non-color badge',
    (_name, vehicleMotionType, altitude, text) => {
      const token = makeVehicleToken({ vehicleMotionType, altitude });
      renderInSvg(
        <VehicleToken token={token} eventState={EMPTY_EVENT_STATE} />,
      );

      const badge = screen.getByTestId('vehicle-altitude-badge');
      expect(badge).toHaveTextContent(text);
      expect(badge).toHaveAttribute(
        'data-vehicle-altitude-badge-motion',
        vehicleMotionType,
      );
      expect(badge).toHaveAttribute(
        'data-vehicle-altitude-badge-altitude',
        String(altitude),
      );
    },
  );

  it('renders hover altitude zero distinctly', () => {
    const token = makeVehicleToken({
      vehicleMotionType: VehicleMotionType.VTOL,
      altitude: 0,
    });
    renderInSvg(<VehicleToken token={token} eventState={EMPTY_EVENT_STATE} />);

    expect(screen.getByTestId('vehicle-altitude-badge')).toHaveTextContent(
      'HOV',
    );
    expect(screen.getByTestId('vehicle-altitude-badge')).toHaveAttribute(
      'data-vehicle-altitude-badge-altitude',
      '0',
    );
  });

  it('omits altitude badge for ground-only vehicles', () => {
    const token = makeVehicleToken({
      vehicleMotionType: VehicleMotionType.Hover,
      altitude: 3,
    });
    renderInSvg(<VehicleToken token={token} eventState={EMPTY_EVENT_STATE} />);

    expect(screen.queryByTestId('vehicle-altitude-badge')).toBeNull();
  });
});

// -----------------------------------------------------------------------------
// Turret indicator (spec §Per-Type Token Rendering — turret separate)
// -----------------------------------------------------------------------------

describe('VehicleToken turret indicator', () => {
  const draw = (overrides: Partial<IVehicleToken>) =>
    renderInSvg(
      <VehicleToken
        token={makeVehicleToken(overrides)}
        eventState={EMPTY_EVENT_STATE}
      />,
    );

  it('omits the turret when the vehicle has none', () => {
    draw({ turretFacing: undefined });
    expect(screen.queryByTestId('vehicle-turret')).toBeNull();
    expect(screen.queryByTestId('vehicle-front-turret')).toBeNull();
  });

  it.each([
    [Facing.North, 0],
    [Facing.Northeast, 60],
    [Facing.Southeast, 120],
    [Facing.South, 180],
    [Facing.Southwest, 240],
    [Facing.Northwest, 300],
  ])('points the turret at hex side %s', (turretFacing, degrees) => {
    draw({ turretFacing });
    expect(
      screen.getByTestId('vehicle-turret').getAttribute('transform'),
    ).toContain(`rotate(${degrees})`);
  });

  it('draws a front turret pointing its own way', () => {
    draw({ turretFacing: Facing.South, frontTurretFacing: Facing.Northeast });
    expect(screen.getByTestId('vehicle-turret')).toHaveAttribute(
      'data-turret-facing',
      `${Facing.South}`,
    );
    expect(
      screen.getByTestId('vehicle-front-turret').getAttribute('transform'),
    ).toContain(`rotate(${60})`);
  });
});

// -----------------------------------------------------------------------------
// Destroyed overlay (spec §Per-Type Token Rendering — destroyed state)
// -----------------------------------------------------------------------------

describe('VehicleToken destroyed state', () => {
  it('renders destroyed overlay when token.isDestroyed is true', () => {
    const token = makeVehicleToken({ isDestroyed: true });
    renderInSvg(<VehicleToken token={token} eventState={EMPTY_EVENT_STATE} />);
    expect(screen.getByTestId('unit-destroyed-overlay')).toBeInTheDocument();
  });

  it('renders destroyed overlay when eventState.destroyed is true', () => {
    const token = makeVehicleToken({ isDestroyed: false });
    renderInSvg(
      <VehicleToken
        token={token}
        eventState={{ ...EMPTY_EVENT_STATE, destroyed: true }}
      />,
    );
    expect(screen.getByTestId('unit-destroyed-overlay')).toBeInTheDocument();
  });

  it('omits destroyed overlay when not destroyed', () => {
    const token = makeVehicleToken({ isDestroyed: false });
    renderInSvg(<VehicleToken token={token} eventState={EMPTY_EVENT_STATE} />);
    expect(screen.queryByTestId('unit-destroyed-overlay')).toBeNull();
  });
});

describe('VehicleToken designation', () => {
  it('renders the designation string', () => {
    const token = makeVehicleToken({ designation: 'HUNT-3A' });
    const { container } = renderInSvg(
      <VehicleToken token={token} eventState={EMPTY_EVENT_STATE} />,
    );
    const texts = Array.from(container.querySelectorAll('text')).map(
      (t) => t.textContent,
    );
    expect(texts).toContain('HUNT-3A');
  });
});

it('shows how many units ride in it, until it is destroyed', () => {
  const vehicle = (overrides: Partial<IVehicleToken>) => (
    <svg>
      <VehicleToken
        token={makeVehicleToken(overrides)}
        eventState={EMPTY_EVENT_STATE}
      />
    </svg>
  );
  const { rerender } = render(vehicle({ passengersAboard: 2 }));
  expect(screen.getByTestId('vehicle-passengers-badge')).toHaveTextContent('2');
  rerender(vehicle({}));
  expect(screen.queryByTestId('vehicle-passengers-badge')).toBeNull();
  rerender(vehicle({ passengersAboard: 2, isDestroyed: true }));
  expect(screen.queryByTestId('vehicle-passengers-badge')).toBeNull();
});

it('keeps the number aboard upright on a turned board and readable from afar', () => {
  const projection = createTabletopProjection([], new Map(), 2);
  render(
    <TabletopProjectionContext.Provider value={projection}>
      <TabletopScaleContext.Provider value={0.5}>
        <svg>
          <VehicleToken
            token={makeVehicleToken({ passengersAboard: 3 })}
            eventState={EMPTY_EVENT_STATE}
          />
        </svg>
      </TabletopScaleContext.Provider>
    </TabletopProjectionContext.Provider>,
  );
  const badge = screen.getByTestId('vehicle-passengers-badge');
  expect(badge).toHaveAttribute('transform', projection.upright);
  expect(badge.firstElementChild?.getAttribute('transform')).toContain(
    'scale(2)',
  );
});

it('frames the tabletop tank itself, with its sign clear of both facing darts', () => {
  const token = makeVehicleToken({
    side: GameSide.Opponent,
    facing: Facing.South,
    turretFacing: Facing.South,
  });
  const projection = createTabletopProjection([token.position], new Map(), 0);
  const { container } = renderInSvg(
    <TabletopProjectionContext.Provider value={projection}>
      <VehicleToken token={token} eventState={EMPTY_EVENT_STATE} />
    </TabletopProjectionContext.Provider>,
  );
  const palette = miniaturePalette(token);
  const hull = container.querySelector('rect');
  expect(hull).toHaveAttribute('fill', palette.base);
  expect(hull).toHaveAttribute('stroke', palette.accent);
  expect(screen.getByText('TK')).toHaveAttribute(
    'transform',
    projection.upright,
  );
  expect(screen.queryByText(token.designation)).toBeNull();
  const points = screen
    .getByTestId('front-marker')
    .getAttribute('points')!
    .split(' ')
    .map((p) => Number(p.split(',')[1]));
  expect(Math.min(...points)).toBeGreaterThan(-30);
  expect(Math.max(...points)).toBeLessThanOrEqual(-12);
  const bounds = tabletopLabelModelBounds(token, 0);
  expect(bounds.top).toBeGreaterThan(-30);
  expect(bounds.bottom).toBeGreaterThanOrEqual(
    -Math.min(...points) * TABLETOP_DEPTH,
  );
});
