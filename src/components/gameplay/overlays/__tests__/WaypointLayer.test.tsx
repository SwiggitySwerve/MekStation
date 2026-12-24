/**
 * WaypointLayer render tests (change `tactical-movement-intent-composer`,
 * tactical-map-interface delta ADDED "Waypoint Composition Interaction", task
 * 3.4). Proves per-leg cost chips, pivot indicators with facing-change MP, and
 * the pop affordance limited to the last waypoint.
 */

import '@testing-library/jest-dom';
import { fireEvent, render } from '@testing-library/react';
import React from 'react';

import type { ILocomotionLeg } from '@/types/gameplay';

import { Facing, MovementType } from '@/types/gameplay';

import type { MapInteractionState } from '../../HexMapDisplay/useMapInteraction';

import { MapHeadingPlates } from '../../HexMapDisplay/HexMapDisplay.tabletop';
import { hexToPixel } from '../../HexMapDisplay/renderHelpers';
import {
  BoardProjectionProvider,
  TabletopScaleContext,
} from '../../HexMapDisplay/TabletopContext';
import {
  createTabletopProjection,
  tabletopHeadingDegrees,
} from '../../HexMapDisplay/tabletopProjection';
import { movementChipKeepouts } from '../../tabletop/labelKeepouts';
import { rectsOverlap } from '../../tabletop/labelReserve';
import {
  LAST_WAYPOINT_RADIUS,
  legPriceChip,
  pivotPrice,
  waypointBadge,
  waypointKeepouts,
} from '../waypointBadge';
import { WaypointLayer } from '../WaypointLayer';
import { leg } from './waypointTestLeg';

/** Render the SVG layer inside an <svg> root so SVG children are valid. */
function renderLayer(ui: React.ReactElement) {
  return render(<svg>{ui}</svg>);
}

describe('WaypointLayer (3.4)', () => {
  it('renders nothing when there are no legs', () => {
    const { queryByTestId } = renderLayer(<WaypointLayer legs={[]} zoom={1} />);
    expect(queryByTestId('waypoint-layer')).toBeNull();
  });

  it('renders a per-leg cost chip for each leg at playable zoom', () => {
    const legs = [leg(1, 0, 4), leg(2, 0, 2, 0, 1, 0)];
    const { getByTestId } = renderLayer(<WaypointLayer legs={legs} zoom={1} />);
    // Chip on the forest waypoint (4 MP) and the second leg (2 MP).
    expect(getByTestId('leg-cost-chip-1-0')).toHaveAttribute(
      'data-leg-mp',
      '4',
    );
    expect(getByTestId('leg-cost-chip-2-0')).toHaveAttribute(
      'data-leg-mp',
      '2',
    );
  });

  describe('prices of a route that crosses itself', () => {
    const flat = {
      center: hexToPixel,
      screen: hexToPixel,
      rotationStep: 0 as const,
      upright: '',
    };
    // Flat mode draws every price box at its board position.
    const priceBoxes = (container: HTMLElement) =>
      Array.from(
        container.querySelectorAll(
          '[data-testid^="leg-cost-chip"] rect, [data-testid^="pivot-indicator"] rect',
        ),
        (rect) => {
          const px = (name: string) => Number(rect.getAttribute(name));
          return {
            x: px('x'),
            y: px('y'),
            width: px('width'),
            height: px('height'),
          };
        },
      );
    const there = leg(1, 0, 2, 3);
    const back = leg(0, 0, 2, 3, 1, 0);

    it.each([
      ['there and back', [there, back]],
      ['three times over one hex pair', [there, back, there]],
      ['past its own turn price', [leg(1, 0, 2, 1), leg(2, -1, 2, 0, 1, 0)]],
    ])('keeps every price readable on a route %s', (_name, legs) => {
      const { container } = renderLayer(<WaypointLayer legs={legs} zoom={1} />);
      const boxes = priceBoxes(container);
      expect(boxes.length).toBeGreaterThan(legs.length);
      expect(
        boxes.flatMap((a, i) =>
          boxes.slice(i + 1).filter((b) => rectsOverlap(a, b)),
        ),
      ).toEqual([]);
      // Name plates reserve the boxes where they are drawn.
      const reserved = waypointKeepouts({ legs, zoom: 1 }, flat, 1);
      for (const box of boxes) {
        expect(reserved).toContainEqual({
          x: expect.closeTo(box.x),
          y: expect.closeTo(box.y),
          width: box.width,
          height: box.height,
        });
      }
    });

    it('leaves earlier prices in place when the route grows by a leg', () => {
      const prices = (count: number) => {
        const { container, unmount } = renderLayer(
          <WaypointLayer
            legs={[there, back, there].slice(0, count)}
            zoom={1}
          />,
        );
        const boxes = priceBoxes(container);
        unmount();
        return boxes;
      };
      const before = prices(2);
      const after = prices(3);
      for (const box of before) expect(after).toContainEqual(box);
    });
  });

  it('gates the cost chips below medium zoom', () => {
    const legs = [leg(1, 0, 4)];
    const { queryByTestId } = renderLayer(
      <WaypointLayer legs={legs} zoom={0.5} />,
    );
    expect(queryByTestId('leg-cost-chip-1-0')).toBeNull();
    // Markers still render regardless of zoom.
    expect(queryByTestId('waypoint-marker-1-0')).not.toBeNull();
  });

  it('renders a pivot indicator with facing-change MP where travel direction changes', () => {
    const legs = [leg(1, 0, 4, 2)];
    const { getByTestId } = renderLayer(<WaypointLayer legs={legs} zoom={1} />);
    const pivot = getByTestId('pivot-indicator-1-0');
    expect(pivot).toHaveAttribute('data-pivot-facing-change', '2');
  });

  it('omits the pivot indicator when there is no facing change', () => {
    const legs = [leg(1, 0, 4, 0)];
    const { queryByTestId } = renderLayer(
      <WaypointLayer legs={legs} zoom={1} />,
    );
    expect(queryByTestId('pivot-indicator-1-0')).toBeNull();
  });

  it('limits the pop affordance to the last waypoint', () => {
    const onPop = jest.fn();
    const legs = [leg(1, 0, 4), leg(2, 0, 2, 0, 1, 0)];
    const { getByTestId } = renderLayer(
      <WaypointLayer legs={legs} zoom={1} onPopLastWaypoint={onPop} />,
    );

    const firstMarker = getByTestId('waypoint-marker-1-0');
    const lastMarker = getByTestId('waypoint-marker-2-0');
    expect(firstMarker).not.toHaveAttribute('data-waypoint-interactive');
    expect(firstMarker).toHaveAttribute('pointer-events', 'none');
    expect(lastMarker).not.toHaveAttribute('pointer-events', 'none');
    expect(lastMarker).toHaveAttribute('data-waypoint-interactive', 'true');

    // Clicking the non-last marker does nothing.
    fireEvent.click(firstMarker);
    expect(onPop).not.toHaveBeenCalled();

    // Clicking the last marker pops.
    fireEvent.click(lastMarker);
    expect(onPop).toHaveBeenCalledTimes(1);
  });

  describe('route total vs per-leg cost (guided battle 241 refit)', () => {
    // Fable 2026-12-16: a 2 MP leg chip read as the route total while the
    // selected Run budget priced the route at 3 MP (final facing turn).
    const legs = [leg(1, 0, 2)];

    it('labels each chip as a leg cost, not a total', () => {
      const { getByTestId } = renderLayer(
        <WaypointLayer legs={legs} zoom={1} />,
      );
      const chip = getByTestId('leg-cost-chip-1-0');
      expect(chip).toHaveTextContent('Leg 2 MP');
      expect(chip).toHaveAttribute('aria-label', 'Leg cost 2 MP');
    });

    it('shows the canonical route total at the pending end of the route', () => {
      const { getByTestId } = renderLayer(
        <WaypointLayer
          legs={legs}
          zoom={1}
          routeTotal={{ mode: MovementType.Run, mp: 3 }}
        />,
      );
      const total = getByTestId('waypoint-route-total');
      expect(total).toHaveAttribute('data-route-total-mp', '3');
      expect(total).toHaveAttribute('data-route-total-mode', 'run');
      expect(total).toHaveTextContent('Run total 3 MP');
    });

    it('names a jump total as the jump route', () => {
      const { getByTestId } = renderLayer(
        <WaypointLayer
          legs={legs}
          zoom={0.5}
          routeTotal={{ mode: MovementType.Jump, mp: 4 }}
        />,
      );
      // The total stays readable below the chip zoom gate.
      expect(getByTestId('waypoint-route-total')).toHaveTextContent(
        'Jump route 4 MP',
      );
    });

    it('invents no total without a selected budget', () => {
      const { queryByTestId } = renderLayer(
        <WaypointLayer legs={legs} zoom={1} />,
      );
      expect(queryByTestId('waypoint-route-total')).toBeNull();
    });

    it('drops the duplicate leg chip when one leg carries the total', () => {
      const { queryByTestId } = renderLayer(
        <WaypointLayer
          legs={legs}
          zoom={1}
          routeTotal={{ mode: MovementType.Run, mp: 3 }}
        />,
      );
      expect(queryByTestId('leg-cost-chip-1-0')).toBeNull();
    });

    it('keeps leg chips on multi-leg routes with a total', () => {
      const { getByTestId } = renderLayer(
        <WaypointLayer
          legs={[leg(1, 0, 2), leg(2, 0, 1, 0, 1, 0)]}
          zoom={1}
          routeTotal={{ mode: MovementType.Run, mp: 3 }}
        />,
      );
      expect(getByTestId('leg-cost-chip-2-0')).toHaveTextContent('Leg 1 MP');
    });

    it.each([0.6, 1, 1.4])(
      'moves a total off a neighboring cost at scale %s',
      (scale) => {
        const route = leg(-1, 0, 2);
        const total = { mode: MovementType.Run, mp: 2 };
        const first = waypointBadge(route, total, null, scale);
        const chip = {
          x: first.rect.x + first.rect.width / 2 - 12,
          y: first.rect.y + 3,
          width: 24,
          height: 14,
        };
        const placed = waypointBadge(route, total, null, scale, null, [chip]);
        const { rect } = placed;
        expect(
          rect.x + rect.width <= chip.x ||
            rect.x >= chip.x + chip.width ||
            rect.y + rect.height <= chip.y ||
            rect.y >= chip.y + chip.height,
        ).toBe(true);
        expect(placed.offset.x).toBeLessThanOrEqual(0);
        expect(placed.label).toBe(first.label);
        expect(placed.font).toBe(first.font);
      },
    );

    it('avoids an actual third-ring cost chip at a small camera scale', () => {
      const scale = 0.6;
      const moving = leg(0, 0, 12, 0, 2, -1);
      const total = { mode: MovementType.Walk, mp: 12 };
      const hex = { q: -3, r: 1 };
      const movement = {
        hex,
        reachable: true,
        movementType: MovementType.Run,
        mpCost: 7,
      };
      const lookup = new Map([['-3,1', { movement }]]);
      const tabletop = createTabletopProjection(
        [hex, moving.to.hex, moving.from.hex],
        new Map(),
        0,
      );
      const [chip] = movementChipKeepouts(
        [hex],
        lookup,
        tabletop.screen,
        scale,
      );
      expect(chip).toBeDefined();
      // The preferred slot really would hide this chip.
      const direct = waypointBadge(moving, total, tabletop, scale);
      expect(rectsOverlap(direct.rect, chip)).toBe(true);
      const interaction = {
        tabletop,
        zoom: 1,
        pan: { x: 0, y: 0 },
        viewBox: { x: -350, y: -250, width: 700, height: 500 },
        viewportSize: { width: 700 * scale, height: 500 * scale },
      } as unknown as MapInteractionState;
      const { getByTestId } = renderLayer(
        <BoardProjectionProvider
          interaction={interaction}
          compactTabletop
          tokens={[]}
        >
          <MapHeadingPlates
            moving={new Map()}
            tokens={[]}
            movementLookup={lookup}
            waypoints={{ legs: [moving], zoom: 1, routeTotal: total }}
          />
        </BoardProjectionProvider>,
      );
      const tag = getByTestId('waypoint-route-total').querySelector('rect')!;
      // The destination is the origin. Its upright SVG units scale directly.
      const px = (name: string) => Number(tag.getAttribute(name)) * scale;
      expect(
        rectsOverlap(
          { x: px('x'), y: px('y'), width: px('width'), height: px('height') },
          chip,
        ),
      ).toBe(false);
    });

    it.each([0, 2, 5] as const)(
      'shows arrival facing at camera step %i without covering the turn price',
      (step) => {
        const moving = leg(0, 0, 3, 1, 0, 2);
        const total = { mode: MovementType.Run, mp: 3, facing: Facing.North };
        const tabletop = createTabletopProjection(
          [moving.from.hex, moving.to.hex],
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
        const { getByTestId } = renderLayer(
          <BoardProjectionProvider
            interaction={interaction}
            compactTabletop
            tokens={[]}
          >
            <MapHeadingPlates
              moving={new Map()}
              tokens={[]}
              waypoints={{ legs: [moving], zoom: 1, routeTotal: total }}
            />
          </BoardProjectionProvider>,
        );
        const badge = getByTestId('waypoint-route-total');
        const pivot = getByTestId('pivot-indicator-0-0');
        const bounds = (element: HTMLElement) => {
          const rect = element.querySelector('rect')!;
          const px = (key: string) => Number(rect.getAttribute(key));
          return {
            x: px('x'),
            y: px('y'),
            width: px('width'),
            height: px('height'),
          };
        };
        // The whole price, leader and arrow share upright bounds. A world-aligned
        // parent inflates the group box on a rotated map at the tablet edge.
        expect(badge.closest('[data-tabletop-upright]')).not.toBeNull();
        expect(badge).toHaveAttribute(
          'aria-label',
          'Run total 3 MP, facing North',
        );
        expect(badge).toHaveTextContent(/^Run total 3 MP$/);
        const heading = badge.querySelector('polygon[data-route-facing="0"]');
        expect(heading).toHaveAttribute(
          'transform',
          expect.stringContaining(
            'rotate(' + tabletopHeadingDegrees(Facing.North, step) + ')',
          ),
        );
        expect(pivot).toHaveTextContent('1 MP');
        expect(rectsOverlap(bounds(badge), bounds(pivot))).toBe(false);
        expect(bounds(badge).width).toBeGreaterThan(
          waypointBadge(moving, { mode: MovementType.Run, mp: 3 }, tabletop, 1)
            .width,
        );
      },
    );

    it('reserves each rendered leg price and pivot for the name plates', () => {
      const first = leg(2, -1, 2, 1);
      const second = leg(2, -3, 3, 0, 2, -1);
      const path = { legs: [first, second], zoom: 1 };
      const tabletop = createTabletopProjection(
        [first.from.hex, first.to.hex, second.to.hex],
        new Map(),
        0,
      );
      const areas = (zoom: number) =>
        waypointKeepouts({ ...path, zoom }, tabletop, 1)!;
      const contains = (x: number, y: number, zoom = 1) =>
        areas(zoom).some(
          (area) =>
            area.x <= x &&
            area.x + area.width >= x &&
            area.y <= y &&
            area.y + area.height >= y,
        );
      const pivot = tabletop.screen(first.to.hex);
      expect(contains(pivot.x, pivot.y - 20)).toBe(true);
      expect(contains(pivot.x / 2, pivot.y / 2)).toBe(true);
      expect(contains(pivot.x, tabletop.screen(second.to.hex).y / 2)).toBe(
        true,
      );
      // The arrow still crosses the midpoint when zoom hides its chip.
      // Only the wider text footprint must disappear.
      const chip = legPriceChip(first, tabletop.screen);
      const bounds = {
        ...chip.rect,
        x: chip.anchor.x + chip.rect.x,
        y: chip.anchor.y + chip.rect.y,
      };
      expect(areas(1)).toContainEqual(bounds);
      expect(areas(0.5)).not.toContainEqual(bounds);
      expect(contains(chip.anchor.x, chip.anchor.y, 0.5)).toBe(true);
    });

    it('keeps a price beside the endpoint instead of lifting it over the next hex', () => {
      const route = leg(0, 0, 3, 0, 2, 0);
      const tabletop = createTabletopProjection(
        [route.from.hex, route.to.hex],
        new Map(),
        0,
      );
      const total = { mode: MovementType.Run, mp: 3 };
      const neighbor = { x: -72, y: -45, width: 24, height: 14 };
      const placed = waypointBadge(route, total, tabletop, 1, null, [neighbor]);
      expect(rectsOverlap(placed.rect, neighbor)).toBe(false);
      expect(placed.offset.y).toBe(0);
      expect(placed.offset.x).toBeLessThan(0);
    });

    it('places one legible total past the route end, clear of the marker', () => {
      // Guided battle 249: the total under the endpoint collided with the
      // mover and its labels; the free side is beyond the route tip.
      const { getByTestId } = renderLayer(
        <WaypointLayer
          legs={[leg(0, -2, 2)]}
          zoom={1}
          routeTotal={{ mode: MovementType.Run, mp: 3 }}
        />,
      );
      const end = getByTestId('waypoint-marker-0--2').querySelector('circle');
      const cx = Number(end?.getAttribute('cx'));
      const cy = Number(end?.getAttribute('cy'));
      const r = Number(end?.getAttribute('r'));
      const total = getByTestId('waypoint-route-total');
      const rect = total.querySelector('rect') as Element;
      const box = {
        x: Number(rect.getAttribute('x')),
        y: Number(rect.getAttribute('y')),
        w: Number(rect.getAttribute('width')),
        h: Number(rect.getAttribute('height')),
      };
      // The short leader connects the price to the pop marker even if an
      // adjacent tile carries its own cost or the camera shifts the price.
      const leader = total.querySelector('line')!;
      expect(leader).not.toBeNull();
      expect(Number(leader.getAttribute('x1'))).toBeCloseTo(cx);
      expect(Number(leader.getAttribute('y1'))).toBeCloseTo(cy);
      expect(Number(leader.getAttribute('x2'))).toBeCloseTo(cx);
      expect(Number(leader.getAttribute('y2'))).toBeLessThanOrEqual(
        box.y + box.h,
      );
      // Route runs up-screen from the mover, so the total sits above the tip.
      expect(box.y + box.h).toBeLessThanOrEqual(cy - r);
      expect(box.x).toBeLessThan(cx);
      expect(box.x + box.w).toBeGreaterThan(cx);
      const fontSize = Number(
        total.querySelector('text')?.getAttribute('font-size'),
      );
      expect(fontSize).toBeGreaterThanOrEqual(11);
      expect(fontSize).toBeLessThanOrEqual(13);
      expect(total).toHaveAttribute('pointer-events', 'none');
    });

    it.each([0.32, 0.62, 1, 2.4])(
      'keeps the route badge legible at screen scale %s',
      (scale) => {
        const { getByTestId } = renderLayer(
          <TabletopScaleContext.Provider value={scale}>
            <WaypointLayer
              legs={legs}
              zoom={1}
              routeTotal={{ mode: MovementType.Run, mp: 3 }}
            />
          </TabletopScaleContext.Provider>,
        );
        const badge = getByTestId('waypoint-route-total');
        const rect = badge.querySelector('rect')!;
        const text = badge.querySelector('text')!;
        const marker = getByTestId('waypoint-marker-1-0').querySelector(
          'circle',
        )!;
        const font = Number(text.getAttribute('font-size')) * scale;
        expect(font).toBeGreaterThanOrEqual(11);
        expect(font).toBeLessThanOrEqual(13);
        expect(Number(rect.getAttribute('height')) * scale).toBeCloseTo(20);
        const x = Number(marker.getAttribute('cx'));
        const y = Number(marker.getAttribute('cy'));
        const left = Number(rect.getAttribute('x'));
        const top = Number(rect.getAttribute('y'));
        const dx = Math.max(
          0,
          left - x,
          x - left - Number(rect.getAttribute('width')),
        );
        const dy = Math.max(
          0,
          top - y,
          y - top - Number(rect.getAttribute('height')),
        );
        expect(
          (Math.hypot(dx, dy) - Number(marker.getAttribute('r'))) * scale,
        ).toBeGreaterThanOrEqual(4);
      },
    );

    it('keeps the last marker clickable with a total present', () => {
      const onPop = jest.fn();
      const { getByTestId } = renderLayer(
        <WaypointLayer
          legs={legs}
          zoom={1}
          onPopLastWaypoint={onPop}
          routeTotal={{ mode: MovementType.Run, mp: 3 }}
        />,
      );
      fireEvent.click(getByTestId('waypoint-marker-1-0'));
      expect(onPop).toHaveBeenCalledTimes(1);
    });

    it('invents no total without a route', () => {
      const { queryByTestId } = renderLayer(
        <WaypointLayer
          legs={[]}
          zoom={1}
          routeTotal={{ mode: MovementType.Run, mp: 1 }}
        />,
      );
      expect(queryByTestId('waypoint-route-total')).toBeNull();
    });
  });

  describe('jump prices a ground-routed dogleg by hex distance', () => {
    // Ground A* routes each leg around terrain and charges turns. A jump flies
    // straight from anchor to anchor with no facing-change charge, so each leg
    // costs its hex distance: (0,0)->(2,0) is 2 hexes, (2,0)->(2,-3) is 3.
    const first: ILocomotionLeg = {
      from: { hex: { q: 0, r: 0 }, facingChange: 0 },
      to: { hex: { q: 2, r: 0 }, facingChange: 1 },
      path: [
        { q: 1, r: -1 },
        { q: 2, r: -1 },
        { q: 3, r: -1 },
        { q: 2, r: 0 },
      ],
      mpCost: 5,
    };
    const second: ILocomotionLeg = {
      from: { hex: { q: 2, r: 0 }, facingChange: 0 },
      to: { hex: { q: 2, r: -3 }, facingChange: 2 },
      path: [
        { q: 3, r: -1 },
        { q: 3, r: -2 },
        { q: 2, r: -2 },
        { q: 2, r: -3 },
      ],
      mpCost: 6,
    };
    const dogleg = [first, second];
    const jump = { mode: MovementType.Jump, mp: 5 };
    const ground = [
      { mode: MovementType.Walk, mp: 11 },
      { mode: MovementType.Run, mp: 11 },
    ];

    function expectGroundPrices(getByTestId: (id: string) => HTMLElement) {
      const firstChip = getByTestId('leg-cost-chip-2-0');
      expect(firstChip).toHaveTextContent('Leg 5 MP');
      expect(firstChip).toHaveAttribute('aria-label', 'Leg cost 5 MP');
      expect(firstChip).toHaveAttribute('data-leg-mp', '5');
      const secondChip = getByTestId('leg-cost-chip-2--3');
      expect(secondChip).toHaveTextContent('Leg 6 MP');
      expect(secondChip).toHaveAttribute('aria-label', 'Leg cost 6 MP');
      expect(secondChip).toHaveAttribute('data-leg-mp', '6');
      expect(getByTestId('pivot-indicator-2-0')).toHaveAttribute(
        'data-pivot-facing-change',
        '1',
      );
      expect(getByTestId('pivot-indicator-2-0')).toHaveTextContent('1 MP');
      expect(getByTestId('pivot-indicator-2--3')).toHaveAttribute(
        'data-pivot-facing-change',
        '2',
      );
      expect(getByTestId('pivot-indicator-2--3')).toHaveTextContent('2 MP');
    }

    it('shows jump distances on each leg chip with no pivot charges', () => {
      const { getByTestId, queryByTestId } = renderLayer(
        <WaypointLayer legs={dogleg} zoom={1} routeTotal={jump} />,
      );
      const firstChip = getByTestId('leg-cost-chip-2-0');
      expect(firstChip).toHaveTextContent(/^Leg 2 MP$/);
      expect(firstChip).toHaveAttribute('aria-label', 'Leg cost 2 MP');
      expect(firstChip).toHaveAttribute('data-leg-mp', '2');
      const secondChip = getByTestId('leg-cost-chip-2--3');
      expect(secondChip).toHaveTextContent(/^Leg 3 MP$/);
      expect(secondChip).toHaveAttribute('aria-label', 'Leg cost 3 MP');
      expect(secondChip).toHaveAttribute('data-leg-mp', '3');
      expect(queryByTestId('pivot-indicator-2-0')).toBeNull();
      expect(queryByTestId('pivot-indicator-2--3')).toBeNull();
      expect(getByTestId('waypoint-layer')).not.toHaveTextContent('↻');
      expect(getByTestId('waypoint-route-total')).toHaveTextContent(
        'Jump route 5 MP',
      );
      // Markers still sit at both anchors.
      expect(getByTestId('waypoint-marker-2-0')).not.toBeNull();
      expect(getByTestId('waypoint-marker-2--3')).toHaveAttribute(
        'data-waypoint-last',
        'true',
      );
    });

    it.each(ground)(
      'restores ground prices and turns when switching back to $mode',
      (total) => {
        const { getByTestId, rerender } = renderLayer(
          <WaypointLayer legs={dogleg} zoom={1} routeTotal={jump} />,
        );
        expect(getByTestId('leg-cost-chip-2-0')).toHaveAttribute(
          'data-leg-mp',
          '2',
        );
        rerender(
          <svg>
            <WaypointLayer legs={dogleg} zoom={1} routeTotal={total} />
          </svg>,
        );
        expectGroundPrices(getByTestId);
      },
    );

    describe('name-plate keepouts', () => {
      const tabletop = createTabletopProjection(
        [first.from.hex, first.to.hex, second.to.hex],
        new Map(),
        0,
      );
      const scale = 1;
      const box = (
        at: { x: number; y: number },
        rect: { x: number; y: number; width: number; height: number },
      ) => ({
        x: (at.x + rect.x) * scale,
        y: (at.y + rect.y) * scale,
        width: rect.width * scale,
        height: rect.height * scale,
      });
      const tipBox = (l: ILocomotionLeg) => {
        const at = tabletop.screen(l.to.hex);
        const radius = LAST_WAYPOINT_RADIUS * scale + 2;
        return {
          x: at.x * scale - radius,
          y: at.y * scale - radius,
          width: 2 * radius,
          height: 2 * radius,
        };
      };
      const chipBox = (l: ILocomotionLeg) => {
        const chip = legPriceChip(l, tabletop.screen);
        return box(chip.anchor, chip.rect);
      };
      const pivotBox = (l: ILocomotionLeg) =>
        box(tabletop.screen(l.to.hex), pivotPrice(l)!.rect);

      it('keeps leg and tip keepouts but drops pivot keepouts under Jump', () => {
        const areas = waypointKeepouts(
          { legs: dogleg, zoom: 1, routeTotal: jump },
          tabletop,
          scale,
        )!;
        for (const l of dogleg) {
          expect(areas).toContainEqual(tipBox(l));
          expect(areas).toContainEqual(chipBox(l));
          expect(areas).not.toContainEqual(pivotBox(l));
        }
      });

      it.each(ground)('reserves pivot keepouts again under $mode', (total) => {
        const areas = waypointKeepouts(
          { legs: dogleg, zoom: 1, routeTotal: total },
          tabletop,
          scale,
        )!;
        for (const l of dogleg) {
          expect(areas).toContainEqual(tipBox(l));
          expect(areas).toContainEqual(chipBox(l));
          expect(areas).toContainEqual(pivotBox(l));
        }
      });
    });
  });
});
