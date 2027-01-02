/**
 * Tests for AerospaceToken — wedge silhouette + velocity vector + altitude
 * badge + landed visual distinction.
 *
 * Focuses on spec-critical behaviours:
 *   - Velocity vector length proportional to velocity
 *   - Velocity vector omitted when landed (altitude === 0)
 *   - Altitude badge shows "GND" when landed, numeric value otherwise
 *   - Destroyed overlay renders
 */

import { screen } from '@testing-library/react';
import React from 'react';

import type { IAerospaceToken } from '@/types/gameplay';

import {
  TabletopProjectionContext,
  TabletopScaleContext,
} from '@/components/gameplay/HexMapDisplay/TabletopContext';
import { createTabletopProjection } from '@/components/gameplay/HexMapDisplay/tabletopProjection';
import { Facing, GameSide, TokenUnitType } from '@/types/gameplay';

import { AerospaceToken } from '../AerospaceToken';
import { EMPTY_EVENT_STATE } from '../tokenTypes';
import { renderInSvg } from './renderInSvg.test-helpers';

function makeAerospaceToken(
  overrides: Partial<IAerospaceToken> = {},
): IAerospaceToken {
  return {
    unitId: 'aero-1',
    name: 'Test Aerospace',
    side: GameSide.Player,
    position: { q: 0, r: 0 },
    facing: Facing.North,
    isSelected: false,
    isValidTarget: false,
    isDestroyed: false,
    designation: 'AERO-1',
    unitType: TokenUnitType.Aerospace,
    altitude: 3,
    velocity: 5,
    ...overrides,
  };
}

describe('AerospaceToken altitude badge', () => {
  it.each([null, 0, 1, 2, 3, 4, 5, 0.5, 1.5, 2.5, 3.5, 4.5, 5.5] as const)(
    'keeps altitude upright on the side clear of the front marker at camera step %s',
    (step) => {
      const projection =
        step === null ? null : createTabletopProjection([], new Map(), step);
      const token = makeAerospaceToken({
        facing: Facing.Northeast,
        altitude: 5,
      });
      renderInSvg(
        <TabletopProjectionContext.Provider value={projection}>
          <TabletopScaleContext.Provider value={0.5}>
            <AerospaceToken token={token} eventState={EMPTY_EVENT_STATE} />
          </TabletopScaleContext.Provider>
        </TabletopProjectionContext.Provider>,
      );
      const number = screen.getByTestId('altitude-badge');
      const badge = number.parentElement!;
      const upright = badge.parentElement!;
      if (projection)
        expect(upright).toHaveAttribute('transform', projection.upright);
      expect(upright).toContainElement(screen.getByText(token.designation));
      const move = /^translate\(([^ ]+) 0\) scale\(([^)]+)\)$/.exec(
        badge.getAttribute('transform')!,
      );
      expect(move).not.toBeNull();
      const x = Number(move![1]);
      const scale = Number(move![2]);
      const width =
        Number(badge.querySelector('rect')!.getAttribute('width')) * scale;
      // Away from a nose that points to the right, else to the right.
      const nose = Math.sin(((token.facing + (step ?? 0)) * Math.PI) / 3);
      const side = nose > 1e-9 ? -1 : 1;
      // For a vertical dart the outer halo extends 13.5 units from centre.
      expect(side * x - width / 2).toBeGreaterThan(14);
      expect(
        Number(number.getAttribute('font-size')) * scale * 0.5,
      ).toBeGreaterThanOrEqual(10);
    },
  );
  it('renders numeric altitude value when airborne', () => {
    const token = makeAerospaceToken({ altitude: 7 });
    renderInSvg(
      <AerospaceToken token={token} eventState={EMPTY_EVENT_STATE} />,
    );
    expect(screen.getByTestId('altitude-badge').textContent).toBe('7');
  });

  it('renders "GND" label when altitude is 0 (landed)', () => {
    const token = makeAerospaceToken({ altitude: 0, velocity: 0 });
    renderInSvg(
      <AerospaceToken token={token} eventState={EMPTY_EVENT_STATE} />,
    );
    expect(screen.getByTestId('altitude-badge').textContent).toBe('GND');
  });
});

// -----------------------------------------------------------------------------
// Velocity vector (spec §Aerospace Velocity + Altitude — Velocity vector length)
// -----------------------------------------------------------------------------

describe('AerospaceToken velocity vector', () => {
  it('omits the velocity vector when landed (altitude === 0)', () => {
    const token = makeAerospaceToken({ altitude: 0, velocity: 5 });
    renderInSvg(
      <AerospaceToken token={token} eventState={EMPTY_EVENT_STATE} />,
    );
    expect(screen.queryByTestId('velocity-vector')).toBeNull();
  });

  it('omits the velocity vector when velocity is 0', () => {
    const token = makeAerospaceToken({ altitude: 3, velocity: 0 });
    renderInSvg(
      <AerospaceToken token={token} eventState={EMPTY_EVENT_STATE} />,
    );
    expect(screen.queryByTestId('velocity-vector')).toBeNull();
  });

  it('vector length grows with velocity (proportional)', () => {
    const slowToken = makeAerospaceToken({ altitude: 3, velocity: 2 });
    const fastToken = makeAerospaceToken({ altitude: 3, velocity: 8 });

    const { container: slowContainer } = renderInSvg(
      <AerospaceToken token={slowToken} eventState={EMPTY_EVENT_STATE} />,
    );
    const { container: fastContainer } = renderInSvg(
      <AerospaceToken token={fastToken} eventState={EMPTY_EVENT_STATE} />,
    );

    const slowLine = slowContainer.querySelector(
      '[data-testid="velocity-vector"]',
    );
    const fastLine = fastContainer.querySelector(
      '[data-testid="velocity-vector"]',
    );
    expect(slowLine).not.toBeNull();
    expect(fastLine).not.toBeNull();

    // Compute vector magnitude from (x1,y1) → (x2,y2). Faster should produce
    // a longer vector (proportional per PX_PER_VELOCITY = 4).
    function magnitude(line: Element | null): number {
      if (!line) return 0;
      const x1 = parseFloat(line.getAttribute('x1') ?? '0');
      const y1 = parseFloat(line.getAttribute('y1') ?? '0');
      const x2 = parseFloat(line.getAttribute('x2') ?? '0');
      const y2 = parseFloat(line.getAttribute('y2') ?? '0');
      return Math.hypot(x2 - x1, y2 - y1);
    }
    expect(magnitude(fastLine)).toBeGreaterThan(magnitude(slowLine));
  });
});

describe('AerospaceToken destroyed state', () => {
  it('renders destroyed overlay when isDestroyed is true', () => {
    const token = makeAerospaceToken({ isDestroyed: true });
    renderInSvg(
      <AerospaceToken token={token} eventState={EMPTY_EVENT_STATE} />,
    );
    expect(screen.getByTestId('unit-destroyed-overlay')).toBeInTheDocument();
  });

  it('omits destroyed overlay when not destroyed', () => {
    const token = makeAerospaceToken({ isDestroyed: false });
    renderInSvg(
      <AerospaceToken token={token} eventState={EMPTY_EVENT_STATE} />,
    );
    expect(screen.queryByTestId('unit-destroyed-overlay')).toBeNull();
  });
});
