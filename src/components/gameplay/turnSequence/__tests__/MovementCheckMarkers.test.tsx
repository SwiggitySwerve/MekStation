// @spec openspec/changes/show-movement-consequences/specs/tactical-map-interface/spec.md
// @spec openspec/changes/show-movement-consequences/specs/tactical-movement-intent/spec.md
import { render, screen } from '@testing-library/react';
import React from 'react';

import { HEX_SIZE } from '@/constants/hexMap';
import {
  MovementType,
  type IBudgetOption,
  type IHexTerrain,
} from '@/types/gameplay';

import { hexToPixel } from '../../HexMapDisplay/renderHelpers';
import {
  TabletopProjectionContext,
  TabletopVisibleRectContext,
} from '../../HexMapDisplay/TabletopContext';
import { createTabletopProjection } from '../../HexMapDisplay/tabletopProjection';
import { formatCheckWarning } from '../../MovementIntentComposer/movementConsequences';
import { movementBudgets } from '../../MovementIntentComposer/movementDecision';
import { WaypointLayer } from '../../overlays/WaypointLayer';
import {
  MovementCheckMarkers,
  movementCheckMarkers,
} from '../MovementCheckMarkers';

const route = [
  { q: 0, r: 0 },
  { q: 1, r: 0 },
  { q: 2, r: 0 },
  { q: 3, r: 0 },
];
const skid = {
  reason: 'Running on pavement',
  hex: { q: 2, r: 0 },
  step: 2,
  targetNumber: 7,
  additionalModifier: 0,
};
const option = (
  mode: MovementType,
  checks: IBudgetOption['checks'] = [],
  affordable = true,
): IBudgetOption => ({
  mode,
  budgetMp: 6,
  ledgerMp: 3,
  affordable,
  heatGenerated: 2,
  attackerToHitModifier: 2,
  checks,
});
const walk = option(MovementType.Walk);
const run = option(MovementType.Run, [skid]);

const draw = (
  props: Partial<React.ComponentProps<typeof MovementCheckMarkers>> = {},
) =>
  render(
    <svg>
      <MovementCheckMarkers budget={run} route={route} {...props} />
    </svg>,
  );

it('marks the forecast hex for the selected mode with the full warning as its name', () => {
  draw();
  const marker = screen.getByRole('img');
  expect(marker).toHaveAttribute('data-hex', '2,0');
  expect(marker).toHaveAccessibleName(formatCheckWarning(run, skid));
  expect(marker.textContent).toContain('hex 2,0');
  expect(screen.getByTestId('movement-check-markers')).toHaveAttribute(
    'pointer-events',
    'none',
  );
  // Offset off the hex centre, where the miniature stands.
  const corner = HEX_SIZE / 2;
  expect(marker.getAttribute('transform')).toMatch(
    new RegExp(`translate\\(${corner} -${corner}\\)$`),
  );
});

it('groups several checks on one hex into one counted marker in route order', () => {
  const late = { ...skid, reason: 'Turning on pavement', step: 3 };
  draw({ budget: option(MovementType.Run, [late, skid]) });
  const markers = screen.getAllByTestId('movement-check-marker');
  expect(markers).toHaveLength(1);
  expect(markers[0]).toHaveAttribute('data-check-count', '2');
  expect(markers[0].getAttribute('aria-label')).toMatch(
    /Running on pavement.*; .*Turning on pavement/,
  );
});

it('shows nothing until one mode is selected, and never for a mode without checks', () => {
  draw({ budget: movementBudgets([walk, run], undefined).preview });
  expect(screen.queryByTestId('movement-check-markers')).toBeNull();
  expect(movementBudgets([walk, run], MovementType.Walk).preview?.mode).toBe(
    MovementType.Walk,
  );
  expect(
    movementBudgets([walk, run], MovementType.Jump).preview,
  ).toBeUndefined();
  expect(movementBudgets([run], undefined).preview?.mode).toBe(
    MovementType.Run,
  );
  // An unaffordable preview is not selected; the one affordable mode is,
  // and it forecasts no checks.
  const overBudget = [walk, option(MovementType.Run, [skid], false)];
  expect(movementBudgets(overBudget, MovementType.Run).preview?.mode).toBe(
    MovementType.Walk,
  );
  const { unmount } = draw({
    budget: movementBudgets(overBudget, MovementType.Run).preview,
  });
  expect(screen.queryByTestId('movement-check-markers')).toBeNull();
  unmount();
});

it('keeps an endpoint warning beside its waypoint and clear of the route total', () => {
  const straight = route.slice(0, 3);
  const { unmount } = draw({ route: straight });
  const offset = HEX_SIZE * 0.55;
  expect(screen.getByRole('img').getAttribute('transform')).toMatch(
    new RegExp(`translate\\(-${offset} 0\\)$`),
  );
  unmount();
  draw({ route: [route[3], route[2]] });
  expect(screen.getByRole('img').getAttribute('transform')).toMatch(
    new RegExp(`translate\\(${offset} 0\\)$`),
  );
});

it.each([
  [-1, true],
  [1, true],
  [-1, false],
  [1, false],
] as const)(
  'keeps the warning off the price when the viewport switches sides (direction %i, total %s)',
  (direction, hasTotal) => {
    const from = route[2 - direction];
    const to = route[2];
    const at = hexToPixel(to);
    // Neither the natural continuation of this route nor a vertical placement
    // fits. The total must sit between the start and the last waypoint.
    const viewport = {
      x: at.x - (direction === 1 ? 160 : 34),
      y: at.y - 21,
      width: 194,
      height: 42,
    };
    const leg = {
      from: { hex: from, facingChange: 0 },
      to: { hex: to, facingChange: 0 },
      path: [to],
      mpCost: 2,
    };
    const waypoints = {
      legs: [leg],
      zoom: 1,
      routeTotal: hasTotal ? { mode: run.mode, mp: run.ledgerMp } : undefined,
    };
    render(
      <svg>
        <TabletopVisibleRectContext.Provider value={viewport}>
          <WaypointLayer {...waypoints} />
          <MovementCheckMarkers
            route={[from, to]}
            budget={run}
            waypoints={waypoints}
          />
        </TabletopVisibleRectContext.Provider>
      </svg>,
    );
    const rect = screen
      .getByTestId(hasTotal ? 'waypoint-route-total' : 'leg-cost-chip-2-0')
      .querySelector('rect')!;
    const price =
      Number(rect.getAttribute('x')) + Number(rect.getAttribute('width')) / 2;
    expect(Math.sign(price - at.x)).toBe(-direction);
    const transform = screen
      .getByTestId('movement-check-marker')
      .getAttribute('transform');
    expect(
      transform?.endsWith(`translate(${direction * HEX_SIZE * 0.55} 0)`),
    ).toBe(true);
  },
);

it('leaves stale and unlocated checks to the text list', () => {
  const stale = { ...skid, hex: { q: 5, r: -2 } };
  const unknown = { ...skid, hex: { q: Number.NaN, r: 0 } };
  expect(
    movementCheckMarkers(option(MovementType.Run, [stale, unknown]), route),
  ).toEqual([]);
  // No drafted route (another side's unit, fog or a cleared draft).
  draw({ route: [] });
  expect(screen.queryByTestId('movement-check-markers')).toBeNull();
});

it('follows the raised, rotated tabletop and stays upright', () => {
  const terrain = new Map<string, IHexTerrain>([
    ['2,0', { coordinate: { q: 2, r: 0 }, elevation: 3, features: [] }],
  ]);
  const flat = draw();
  const flatTransform = screen.getByRole('img').getAttribute('transform');
  flat.unmount();
  const projection = createTabletopProjection(route, terrain, 2);
  render(
    <svg>
      <TabletopProjectionContext.Provider value={projection}>
        <MovementCheckMarkers budget={run} route={route} />
      </TabletopProjectionContext.Provider>
    </svg>,
  );
  const transform = screen.getByRole('img').getAttribute('transform');
  expect(transform).not.toBe(flatTransform);
  expect(transform).toContain(projection.upright);
});
