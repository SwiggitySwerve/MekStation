/**
 * Tabletop anchoring for the per-hex map overlays (movement cost, cover,
 * LOS line, sensor rings, objective markers): lifted centres from the
 * projection owner, upright text, unchanged legacy output and names.
 */

import '@testing-library/jest-dom';
import { render } from '@testing-library/react';
import React from 'react';

import type { IHexCoordinate, IHexTerrain, IUnitToken } from '@/types/gameplay';
import type { IObjectiveMarker } from '@/types/scenario/ScenarioInterfaces';

import { HEX_HEIGHT, HEX_SIZE } from '@/constants/hexMap';
import { Facing, GameSide, TokenUnitType } from '@/types/gameplay';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { hexagonOf } from '@/utils/gameplay/boardShape';

import type { ITabletopProjection } from '../tabletopProjection';

import { SensorRingsLayer } from '../HexMapDisplay.layers';
import { ObjectiveMarkersLayer } from '../ObjectiveMarkersLayer';
import { CoverOverlay, LOSLine, MovementCostOverlay } from '../Overlays';
import { projectMapPoint } from '../projection';
import { hexPath, hexToPixel } from '../renderHelpers';
import { TabletopProjectionContext } from '../TabletopContext';
import { createTabletopProjection } from '../tabletopProjection';

const UPRIGHT = 'rotate(-120) scale(1 1.3157894736842106)';

function lifted(hex: IHexCoordinate): { x: number; y: number } {
  const flat = hexToPixel(hex);
  return { x: flat.x + 5 + hex.q, y: flat.y - 9 - hex.r };
}

const stubProjection = {
  upright: UPRIGHT,
  center: lifted,
  screen: lifted,
  rotationStep: 0,
  lift: () => 0,
  contains: () => false,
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

function uprightAnchor(element: Element | null): { x: number; y: number } {
  const outer = element?.closest('[data-tabletop-upright="true"]');
  expect(outer).not.toBeNull();
  expect(outer?.firstElementChild?.getAttribute('transform')).toBe(UPRIGHT);
  const match = /translate\(([-\d.e]+) ([-\d.e]+)\)/.exec(
    outer?.getAttribute('transform') ?? '',
  );
  return { x: Number(match?.[1]), y: Number(match?.[2]) };
}

const HEX: IHexCoordinate = { q: 2, r: -1 };
/** A cover mark on level ground stands 6 units inside the tile edge. */
const COVER_SIZE = HEX_SIZE * (1 - 12 / HEX_HEIGHT);
const woods: IHexTerrain = {
  coordinate: HEX,
  elevation: 2,
  features: [{ type: TerrainType.HeavyWoods, level: 2 }],
};

describe('per-hex overlays in tabletop mode', () => {
  it('lifts the movement cost disc and keeps its text upright', () => {
    const { getByTestId } = renderSvg(
      <MovementCostOverlay hex={HEX} terrain={woods} />,
      true,
    );
    const group = getByTestId('movement-cost-overlay-hex-2--1');
    expect(uprightAnchor(group.querySelector('text'))).toEqual(lifted(HEX));
    const disk = group.querySelector('circle')!;
    expect(Number(disk.getAttribute('cx'))).toBeLessThan(0);
    expect(group.querySelector('text')).toHaveAttribute(
      'x',
      disk.getAttribute('cx'),
    );
    expect(group).toHaveAttribute('aria-label');
    expect(group.querySelector('title')?.textContent).toContain(
      'Terrain movement cost',
    );
  });

  it('traces all six full-cover edges on the lifted face without a fill', () => {
    const { getByTestId } = renderSvg(
      <CoverOverlay hex={HEX} terrain={woods} />,
      true,
    );
    const group = getByTestId('cover-overlay-hex-2--1');
    const center = lifted(HEX);
    expect(group.querySelector('path')).toHaveAttribute(
      'd',
      hexPath(center.x, center.y, COVER_SIZE),
    );
    expect(group).toHaveAccessibleName(/Full cover/i);
    expect(group.querySelector('path')).toHaveAttribute('fill', 'none');
  });

  it.each([0, 1, 2, 3, 4, 5] as const)(
    'traces the three complete lower edges after tabletop rotation %i',
    (step) => {
      const tile = {
        ...woods,
        features: [{ type: TerrainType.LightWoods, level: 1 }],
      };
      const projection = createTabletopProjection(
        [HEX],
        new Map([['2,-1', tile]]),
        step,
      );
      const { getByTestId } = render(
        <TabletopProjectionContext.Provider value={projection}>
          <svg>
            <CoverOverlay hex={HEX} terrain={tile} />
          </svg>
        </TabletopProjectionContext.Provider>,
      );
      const group = getByTestId('cover-overlay-hex-2--1');
      const center = projection.screen(HEX);
      const paths = group.querySelectorAll('path');
      expect(paths).toHaveLength(2);
      for (const path of paths) {
        expect(path).toHaveAttribute('fill', 'none');
        expect(path).not.toHaveAttribute('stroke-dasharray');
        const d = path.getAttribute('d')!;
        expect(d).not.toMatch(/z/i);
        const points = d.slice(1).split('L');
        expect(points).toHaveLength(4);
        points.forEach((point, i) => {
          const [x, y] = point.split(',').map(Number);
          const actual = projectMapPoint({ x, y }, 'tabletop', step);
          const expected = projectMapPoint(
            {
              x: COVER_SIZE * Math.cos((i * Math.PI) / 3),
              y: COVER_SIZE * Math.sin((i * Math.PI) / 3),
            },
            'tabletop',
          );
          expect(actual.x - center.x).toBeCloseTo(expected.x, 2);
          expect(actual.y - center.y).toBeCloseTo(expected.y, 2);
        });
      }
    },
  );

  it.each([true, false])(
    'keeps cost off center over a passive outline (tabletop=%s)',
    (tabletop) => {
      const { getByTestId } = renderSvg(
        <>
          <MovementCostOverlay hex={HEX} terrain={woods} />
          <CoverOverlay hex={HEX} terrain={woods} />
        </>,
        tabletop,
      );
      const center = tabletop ? { x: 0, y: 0 } : hexToPixel(HEX);
      const cost = getByTestId('movement-cost-overlay-hex-2--1').querySelector(
        'circle',
      )!;
      const outline = getByTestId('cover-overlay-hex-2--1');
      const cx = Number(cost.getAttribute('cx'));
      const r = Number(cost.getAttribute('r'));
      expect(cx + r).toBeLessThan(center.x);
      expect(outline).toHaveAttribute('pointer-events', 'none');
      expect(outline.querySelector('[data-tabletop-upright]')).toBeNull();
      expect(Number(cost.getAttribute('cy')) - r).toBeGreaterThan(center.y + 6);
      expect(cost).toHaveAttribute(
        'fill',
        getByTestId('movement-cost-overlay-hex-2--1').getAttribute(
          'data-terrain-movement-cost-fill',
        ),
      );
    },
  );

  it('ends the LOS line at lifted centres', () => {
    const from = { q: 0, r: 0 };
    const { container } = renderSvg(
      <LOSLine from={from} to={HEX} hasLOS />,
      true,
    );
    const line = container.querySelector('line');
    expect(Number(line?.getAttribute('x1'))).toBe(lifted(from).x);
    expect(Number(line?.getAttribute('y2'))).toBe(lifted(HEX).y);
  });

  it('centres sensor rings on the displayed lifted hex', () => {
    const token = {
      unitId: 'u1',
      name: 'Scout',
      side: GameSide.Player,
      position: HEX,
      facing: Facing.North,
      isSelected: false,
      isValidTarget: false,
      isDestroyed: false,
      designation: 'SCT',
      unitType: TokenUnitType.Mech,
      sensorRange: 2,
    } as IUnitToken;
    const { getByTestId } = renderSvg(
      <SensorRingsLayer orderedTokens={[token]} />,
      true,
    );
    const ring = getByTestId('sensor-ring-u1');
    expect(Number(ring.getAttribute('cx'))).toBe(lifted(HEX).x);
    expect(Number(ring.getAttribute('cy'))).toBe(lifted(HEX).y);
    expect(ring).toHaveAttribute('aria-label');
  });

  it('lifts objective markers and keeps progress text upright', () => {
    const marker: IObjectiveMarker = {
      id: 'obj',
      hexKey: '2,-1',
      objectiveType: 'capture',
      owningSide: 'neutral',
      controlSide: 'neutral',
      controlRule: 'sole-occupancy',
      holdTurnsRequired: 3,
      holdProgress: 1,
    } as IObjectiveMarker;
    const { getByTestId } = renderSvg(
      <ObjectiveMarkersLayer
        size={hexagonOf(5)}
        objectives={{ '2,-1': marker }}
        tokens={[]}
        friendlySide={GameSide.Player}
      />,
      true,
    );
    const circle = getByTestId('objective-marker-obj').querySelector('circle');
    expect(Number(circle?.getAttribute('cx'))).toBe(lifted(HEX).x);
    expect(uprightAnchor(getByTestId('objective-progress-obj'))).toEqual(
      lifted(HEX),
    );
    expect(getByTestId('objective-progress-obj')).toHaveTextContent('1/3');
  });
});

describe('per-hex overlays in legacy modes', () => {
  it('keeps flat coordinates without upright wrappers', () => {
    const { container, getByTestId } = renderSvg(
      <>
        <MovementCostOverlay hex={HEX} terrain={woods} />
        <CoverOverlay hex={HEX} terrain={woods} />
        <LOSLine from={{ q: 0, r: 0 }} to={HEX} hasLOS={false} />
      </>,
      false,
    );
    expect(container.querySelector('[data-tabletop-upright]')).toBeNull();
    const disc = getByTestId('movement-cost-overlay-hex-2--1').querySelector(
      'circle',
    );
    expect(Number(disc?.getAttribute('cx'))).toBe(hexToPixel(HEX).x - 14);
    const outline = getByTestId('cover-overlay-hex-2--1').querySelector('path');
    expect(outline).toHaveAttribute(
      'd',
      hexPath(hexToPixel(HEX).x, hexToPixel(HEX).y, COVER_SIZE),
    );
    expect(
      Number(
        container.querySelector('line[stroke-dasharray]')?.getAttribute('x2'),
      ),
    ).toBe(hexToPixel(HEX).x);
  });
});
