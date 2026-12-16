/**
 * Tabletop anchoring for the per-hex map overlays (movement cost, cover,
 * LOS line, sensor rings, objective markers): lifted centres from the
 * projection owner, upright text, unchanged legacy output and names.
 *
 * @spec openspec/specs/tactical-map-interface/spec.md
 */

import '@testing-library/jest-dom';
import { render } from '@testing-library/react';
import React from 'react';

import type { IHexCoordinate, IHexTerrain, IUnitToken } from '@/types/gameplay';
import type { IObjectiveMarker } from '@/types/scenario/ScenarioInterfaces';

import { Facing, GameSide, TokenUnitType } from '@/types/gameplay';
import { TerrainType } from '@/types/gameplay/TerrainTypes';

import type { ITabletopProjection } from '../tabletopProjection';

import {
  ObjectiveMarkersLayer,
  SensorRingsLayer,
} from '../HexMapDisplay.layers';
import { CoverOverlay, LOSLine, MovementCostOverlay } from '../Overlays';
import { hexToPixel } from '../renderHelpers';
import { TabletopProjectionContext } from '../TabletopContext';

const UPRIGHT = 'rotate(-120) scale(1 1.3157894736842106)';

function lifted(hex: IHexCoordinate): { x: number; y: number } {
  const flat = hexToPixel(hex);
  return { x: flat.x + 5 + hex.q, y: flat.y - 9 - hex.r };
}

const stubProjection = {
  upright: UPRIGHT,
  center: lifted,
  screen: lifted,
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
    expect(group.querySelector('circle')).toHaveAttribute('cx', '0');
    expect(group).toHaveAttribute('aria-label');
    expect(group.querySelector('title')?.textContent).toContain(
      'Terrain movement cost',
    );
  });

  it('lifts the cover shield and label upright', () => {
    const { getByTestId } = renderSvg(
      <CoverOverlay hex={HEX} terrain={woods} />,
      true,
    );
    const group = getByTestId('cover-overlay-hex-2--1');
    expect(uprightAnchor(group.querySelector('path'))).toEqual(lifted(HEX));
    expect(group.querySelector('path')?.getAttribute('d')).toMatch(/^M0,-14/);
  });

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
    expect(Number(disc?.getAttribute('cx'))).toBe(hexToPixel(HEX).x);
    const text = getByTestId('cover-overlay-hex-2--1').querySelector('text');
    expect(Number(text?.getAttribute('y'))).toBe(hexToPixel(HEX).y + 17);
    expect(
      Number(
        container.querySelector('line[stroke-dasharray]')?.getAttribute('x2'),
      ),
    ).toBe(hexToPixel(HEX).x);
  });
});
