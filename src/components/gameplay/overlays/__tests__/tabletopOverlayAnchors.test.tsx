/**
 * Tabletop anchoring for the map path overlays: endpoints and per-hex
 * glyphs sit on the lifted cell centre from the projection owner, text is
 * drawn upright, and legacy camera modes keep their flat coordinates and
 * DOM shape.
 *
 * @spec openspec/specs/tactical-map-interface/spec.md
 */

import '@testing-library/jest-dom';
import { render } from '@testing-library/react';
import React from 'react';

import type { ITabletopProjection } from '@/components/gameplay/HexMapDisplay/tabletopProjection';
import type { IHexCoordinate, ILocomotionLeg } from '@/types/gameplay';
import type { IHex, IHexGrid } from '@/types/gameplay/HexGridInterfaces';

import { hexToPixel } from '@/components/gameplay/HexMapDisplay/renderHelpers';
import {
  TabletopProjectionContext,
  TabletopScaleContext,
} from '@/components/gameplay/HexMapDisplay/TabletopContext';
import { Facing } from '@/types/gameplay';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { coordToKey } from '@/utils/gameplay/hexMath';

import { FiringArcOverlay } from '../FiringArcOverlay';
import { LineOfSightOverlay } from '../LineOfSightOverlay';
import { PhysicalAttackIntentArrow } from '../PhysicalAttackIntentArrow';
import { WaypointLayer } from '../WaypointLayer';

const UPRIGHT = 'rotate(-60) scale(1 1.3157894736842106)';

/** Lift differs per hex so a wrong hex or a flat centre both fail. */
function liftOf(hex: IHexCoordinate): { x: number; y: number } {
  return { x: 3 + hex.q, y: -11 - 2 * hex.r };
}

function lifted(hex: IHexCoordinate): { x: number; y: number } {
  const flat = hexToPixel(hex);
  const delta = liftOf(hex);
  return { x: flat.x + delta.x, y: flat.y + delta.y };
}

function screenOf(hex: IHexCoordinate): { x: number; y: number } {
  return { x: 1000 + hex.q * 100, y: 2000 + hex.r * 100 };
}

const stubProjection = {
  rotationStep: 1,
  levelHeight: 7.33,
  upright: UPRIGHT,
  lift: () => 0,
  offset: liftOf,
  center: lifted,
  screen: screenOf,
  baseClearance: () => 10,
} as unknown as ITabletopProjection;

function renderSvg(ui: React.ReactElement, tabletop: boolean) {
  return render(
    <TabletopProjectionContext.Provider
      value={tabletop ? stubProjection : null}
    >
      <svg>{ui}</svg>
    </TabletopProjectionContext.Provider>,
  );
}

function num(element: Element | null, attribute: string): number {
  expect(element).not.toBeNull();
  return Number(element?.getAttribute(attribute));
}

function uprightAnchor(element: Element): { x: number; y: number } {
  const outer = element.closest('[data-tabletop-upright="true"]');
  expect(outer).not.toBeNull();
  const inner = outer?.firstElementChild;
  expect(inner?.getAttribute('transform')).toBe(UPRIGHT);
  const match = /translate\(([-\d.e]+) ([-\d.e]+)\)/.exec(
    outer?.getAttribute('transform') ?? '',
  );
  expect(match).not.toBeNull();
  return { x: Number(match?.[1]), y: Number(match?.[2]) };
}

function leg(
  from: IHexCoordinate,
  to: IHexCoordinate,
  facingChange = 0,
): ILocomotionLeg {
  return {
    from: { hex: from, facingChange: 0 },
    to: { hex: to, facingChange },
    path: [to],
    mpCost: 2,
  };
}

const A: IHexCoordinate = { q: 0, r: 0 };
const B: IHexCoordinate = { q: 2, r: 1 };

describe('WaypointLayer tabletop anchoring', () => {
  const legs = [leg(A, { q: 1, r: 0 }), leg({ q: 1, r: 0 }, B, 1)];

  it('draws legs, markers and chips on lifted centres with upright text', () => {
    const { container, getByTestId, getByText } = renderSvg(
      <WaypointLayer legs={legs} zoom={1} onPopLastWaypoint={() => {}} />,
      true,
    );
    const line = container.querySelectorAll('line')[1];
    expect(num(line, 'x1')).toBe(lifted({ q: 1, r: 0 }).x);
    expect(num(line, 'y2')).toBe(lifted(B).y);
    const marker = getByTestId('waypoint-marker-2-1').querySelector('circle');
    expect(num(marker, 'cx')).toBe(lifted(B).x);
    expect(num(marker, 'cy')).toBe(lifted(B).y);
    expect(uprightAnchor(getByText('↻ 1 MP'))).toEqual(lifted(B));
    const chip = getByTestId('leg-cost-chip-2-1');
    const from = lifted({ q: 1, r: 0 });
    expect(uprightAnchor(chip.querySelector('text') as Element)).toEqual({
      x: (from.x + lifted(B).x) / 2,
      y: (from.y + lifted(B).y) / 2,
    });
    expect(getByTestId('waypoint-marker-2-1')).toHaveAttribute(
      'aria-label',
      'Remove last waypoint at 2, 1',
    );
  });

  it('keeps legacy flat coordinates and no upright wrappers', () => {
    const { container, getByTestId } = renderSvg(
      <WaypointLayer legs={legs} zoom={1} onPopLastWaypoint={() => {}} />,
      false,
    );
    expect(container.querySelector('[data-tabletop-upright]')).toBeNull();
    const marker = getByTestId('waypoint-marker-2-1').querySelector('circle');
    expect(num(marker, 'cx')).toBe(hexToPixel(B).x);
    const pivot = getByTestId('pivot-indicator-2-1').querySelector('text');
    expect(num(pivot, 'y')).toBe(hexToPixel(B).y - 16);
  });
});

describe('PhysicalAttackIntentArrow tabletop anchoring', () => {
  it('pads the charge arrow from lifted centres', () => {
    const { container } = renderSvg(
      <PhysicalAttackIntentArrow from={A} to={B} variant="charge" />,
      true,
    );
    const line = container.querySelector('line');
    const start = lifted(A);
    const end = lifted(B);
    const length = Math.hypot(end.x - start.x, end.y - start.y);
    expect(num(line, 'x1')).toBeCloseTo(
      start.x + ((end.x - start.x) / length) * 18,
    );
    expect(num(line, 'y2')).toBeCloseTo(
      end.y - ((end.y - start.y) / length) * 18,
    );
  });

  it('draws the DFA arc screen-aligned so it bows up on screen', () => {
    const { container, getByTestId } = renderSvg(
      <PhysicalAttackIntentArrow from={A} to={B} variant="dfa" />,
      true,
    );
    const upright = getByTestId('intent-arrow-dfa').querySelector(
      '[data-tabletop-upright="true"]',
    );
    expect(upright).toHaveAttribute('transform', UPRIGHT);
    const d = container
      .querySelector('path[stroke-dasharray]')
      ?.getAttribute('d');
    const [sx, sy, , my, , ey] = (d ?? '')
      .replace(/[MQ]/g, ' ')
      .trim()
      .split(/\s+/)
      .map(Number);
    expect(sx).toBeGreaterThan(1000);
    expect(sy).toBeGreaterThan(2000);
    expect(my).toBeCloseTo((sy + ey) / 2 - 40);
  });

  it('centres the push ghost on the lifted destination', () => {
    const { container } = renderSvg(
      <PhysicalAttackIntentArrow
        from={A}
        to={{ q: 1, r: 0 }}
        variant="push"
        pushDestination={B}
      />,
      true,
    );
    const first = container
      .querySelector('polygon')
      ?.getAttribute('points')
      ?.split(' ')[0]
      .split(',')
      .map(Number);
    expect(first?.[0]).toBeCloseTo(lifted(B).x + 26);
    expect(first?.[1]).toBeCloseTo(lifted(B).y);
  });

  it('leaves legacy DFA geometry flat', () => {
    const { container, getByTestId } = renderSvg(
      <PhysicalAttackIntentArrow from={A} to={B} variant="dfa" />,
      false,
    );
    expect(
      getByTestId('intent-arrow-dfa').querySelector('[data-tabletop-upright]'),
    ).toBeNull();
    const d = container
      .querySelector('path[stroke-dasharray]')
      ?.getAttribute('d');
    expect(Number((d ?? '').split(/\s+/)[1])).toBeLessThan(1000);
  });
});

function grid(hexes: readonly IHexCoordinate[]): IHexGrid {
  const map = new Map<string, IHex>();
  for (const coord of hexes) {
    map.set(coordToKey(coord), {
      coord,
      occupantId: null,
      terrain: coord.q === 1 ? TerrainType.LightWoods : TerrainType.Clear,
      elevation: 0,
    });
  }
  return { config: { radius: 10 }, hexes: map };
}

describe('LineOfSightOverlay tabletop anchoring', () => {
  const T: IHexCoordinate = { q: 2, r: 0 };
  const losGrid = grid([A, { q: 1, r: 0 }, T]);

  it('ends the line at lifted centres and keeps badge and icons upright', () => {
    const { getByTestId, container } = renderSvg(
      <LineOfSightOverlay origin={A} target={T} grid={losGrid} />,
      true,
    );
    const line = getByTestId('los-line');
    expect(num(line, 'x1')).toBe(lifted(A).x);
    expect(num(line, 'y1')).toBe(lifted(A).y);
    expect(num(line, 'x2')).toBe(lifted(T).x);
    expect(num(line, 'y2')).toBe(lifted(T).y);
    const badgeText = getByTestId('los-state-badge').querySelector('text');
    expect(uprightAnchor(badgeText as Element)).toEqual({
      x: (lifted(A).x + lifted(T).x) / 2,
      y: (lifted(A).y + lifted(T).y) / 2,
    });
    const annotation = container.querySelector('[data-icon]');
    expect(annotation).not.toBeNull();
    expect(annotation).toHaveAttribute('aria-label');
    expect(
      uprightAnchor(annotation?.querySelector('path, rect') as Element),
    ).toEqual(lifted({ q: 1, r: 0 }));
    expect(getByTestId('line-of-sight-overlay')).toHaveAttribute(
      'aria-live',
      'polite',
    );
  });

  it('keeps legacy line endpoints flat', () => {
    const { getByTestId, container } = renderSvg(
      <LineOfSightOverlay origin={A} target={T} grid={losGrid} />,
      false,
    );
    expect(num(getByTestId('los-line'), 'x2')).toBe(hexToPixel(T).x);
    expect(container.querySelector('[data-tabletop-upright]')).toBeNull();
  });
});

describe('FiringArcOverlay tabletop anchoring', () => {
  const unit = { coord: A, facing: Facing.North };
  const hexes = [A, { q: 0, r: -1 }, { q: 0, r: -2 }];

  it('translates arc fills and glyphs to the lifted centre', () => {
    const { getByTestId } = renderSvg(
      <TabletopScaleContext.Provider value={1.5}>
        <FiringArcOverlay unit={unit} hexes={hexes} maxRange={3} zoom={1} />
      </TabletopScaleContext.Provider>,
      true,
    );
    const hex = { q: 0, r: -1 };
    const key = coordToKey(hex);
    const flatPath = getByTestId(`firing-arc-fill-${key}`).getAttribute('d');
    expect(flatPath).toBeTruthy();
    const firstPoint = /M\s*([-\d.]+)[ ,]([-\d.]+)/.exec(flatPath ?? '');
    const legacyFirst = (() => {
      const legacy = renderSvg(
        <FiringArcOverlay unit={unit} hexes={hexes} maxRange={3} zoom={1} />,
        false,
      );
      const d = legacy.container
        .querySelector(`[data-testid="firing-arc-fill-${key}"]`)
        ?.getAttribute('d');
      legacy.unmount();
      return /M\s*([-\d.]+)[ ,]([-\d.]+)/.exec(d ?? '');
    })();
    expect(Number(firstPoint?.[1]) - Number(legacyFirst?.[1])).toBeCloseTo(
      liftOf(hex).x,
    );
    expect(Number(firstPoint?.[2]) - Number(legacyFirst?.[2])).toBeCloseTo(
      liftOf(hex).y,
    );
    const label = getByTestId(`firing-arc-label-${key}`).querySelector('text');
    expect(uprightAnchor(label as Element)).toEqual(lifted(hex));
    expect(getByTestId(`firing-arc-hex-${key}`)).toHaveAttribute(
      'aria-label',
      `Front arc at (0, -1)`,
    );
  });

  it('keeps legacy arc labels at flat coordinates', () => {
    const { getByTestId, container } = renderSvg(
      <FiringArcOverlay unit={unit} hexes={hexes} maxRange={3} zoom={1} />,
      false,
    );
    expect(container.querySelector('[data-tabletop-upright]')).toBeNull();
    const label = getByTestId('firing-arc-label-0,-1').querySelector('text');
    expect(num(label, 'x')).toBe(hexToPixel({ q: 0, r: -1 }).x);
  });
});
