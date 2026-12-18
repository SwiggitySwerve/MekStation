/**
 * WaypointLayer terminal facing tests. When the selected budget supplies a
 * final facing that differs from the last travel direction, the route draws a
 * directional heading glyph on the terminal hex itself, not only inside the
 * route-total badge. The glyph tracks every tabletop camera step.
 *
 * @spec openspec/changes/show-movement-consequences/specs/tactical-map-interface/spec.md
 * @spec openspec/changes/tactical-movement-intent-composer/specs/tactical-map-interface/spec.md
 */

import '@testing-library/jest-dom';
import { render } from '@testing-library/react';
import React from 'react';

import type { ILocomotionLeg } from '@/types/gameplay';

import { Facing, MovementType } from '@/types/gameplay';

import type { MapInteractionState } from '../../HexMapDisplay/useMapInteraction';

import { MapHeadingPlates } from '../../HexMapDisplay/HexMapDisplay.tabletop';
import { BoardProjectionProvider } from '../../HexMapDisplay/TabletopContext';
import {
  createTabletopProjection,
  tabletopHeadingDegrees,
} from '../../HexMapDisplay/tabletopProjection';

// Travel runs straight north from (0,2) to (0,0), then turns two hexsides
// to finish facing Southeast.
const route: ILocomotionLeg = {
  from: { hex: { q: 0, r: 2 }, facingChange: 0 },
  to: { hex: { q: 0, r: 0 }, facingChange: 2 },
  path: [
    { q: 0, r: 1 },
    { q: 0, r: 0 },
  ],
  mpCost: 4,
};
const TRAVEL = Facing.North;
const FINAL = Facing.Southeast;
const STEPS = [0, 1, 2, 3, 4, 5] as const;

function renderRoute(step: (typeof STEPS)[number], facing?: Facing) {
  const tabletop = createTabletopProjection(
    [route.from.hex, route.to.hex],
    new Map(),
    step,
  );
  const interaction = {
    tabletop,
    zoom: 1,
    pan: { x: 0, y: 0 },
    viewBox: { x: -350, y: -250, width: 700, height: 500 },
    viewportSize: { width: 700, height: 500 },
  } as unknown as MapInteractionState;
  const routeTotal = { mode: MovementType.Run, mp: 6, facing };
  return render(
    <svg>
      <BoardProjectionProvider
        interaction={interaction}
        compactTabletop
        tokens={[]}
      >
        <MapHeadingPlates
          moving={new Map()}
          tokens={[]}
          waypoints={{ legs: [route], zoom: 1, routeTotal }}
        />
      </BoardProjectionProvider>
    </svg>,
  );
}

/** Facing glyphs outside the route-total badge. */
function terminalGlyphs(layer: HTMLElement): Element[] {
  return Array.from(layer.querySelectorAll('[data-route-facing]')).filter(
    (glyph) => !glyph.closest('[data-testid="waypoint-route-total"]'),
  );
}

describe('WaypointLayer terminal facing', () => {
  it.each(STEPS)(
    'draws the final facing on the terminal hex at camera step %i',
    (step) => {
      const heading = tabletopHeadingDegrees(FINAL, step);
      // The fixture is only meaningful if the final facing reads differently
      // from the travel direction at this camera step.
      expect(heading).not.toBeCloseTo(tabletopHeadingDegrees(TRAVEL, step));
      const { getByTestId } = renderRoute(step, FINAL);
      const glyphs = terminalGlyphs(getByTestId('waypoint-layer'));
      expect(glyphs).toHaveLength(1);
      const [glyph] = glyphs;
      expect(glyph).toHaveAttribute('data-route-facing', String(FINAL));
      // Anchored on the terminal marker, upright at its lifted centre.
      const marker = getByTestId('waypoint-marker-0-0');
      expect(marker).toHaveAttribute('data-waypoint-last', 'true');
      expect(marker).toContainElement(glyph as HTMLElement);
      const circle = marker.querySelector('circle')!;
      const upright = glyph.closest('[data-tabletop-upright="true"]');
      expect(upright).not.toBeNull();
      expect(marker).toContainElement(upright as HTMLElement);
      expect(upright).toHaveAttribute(
        'transform',
        `translate(${circle.getAttribute('cx')} ${circle.getAttribute('cy')})`,
      );
      expect(glyph.getAttribute('transform')).toContain(`rotate(${heading})`);
      // The badge keeps its own matching heading.
      expect(
        getByTestId('waypoint-route-total').querySelector(
          `polygon[data-route-facing="${FINAL}"]`,
        ),
      ).toHaveAttribute(
        'transform',
        expect.stringContaining(`rotate(${heading})`),
      );
    },
  );

  it.each(STEPS)(
    'draws no terminal facing without a final facing at camera step %i',
    (step) => {
      const { getByTestId } = renderRoute(step);
      const layer = getByTestId('waypoint-layer');
      expect(layer.querySelectorAll('[data-route-facing]')).toHaveLength(0);
      expect(getByTestId('waypoint-route-total')).toHaveAttribute(
        'aria-label',
        'Run total 6 MP',
      );
      expect(getByTestId('waypoint-marker-0-0')).toHaveAttribute(
        'data-waypoint-last',
        'true',
      );
    },
  );
});
