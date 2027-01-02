import { render } from '@testing-library/react';
import React from 'react';

import type { IHexTerrain } from '@/types/gameplay';

import { TerrainType } from '@/types/gameplay';
import { coordToKey } from '@/utils/gameplay/hexMath';

import type { IBoardSurroundSceneryRequest } from '../HexMapDisplay.boardSurroundTabletop';

import { BoardSurroundLayer } from '../HexMapDisplay.boardSurroundLayer';
import { generateHexesInRadius } from '../renderHelpers';
import { createTabletopProjection } from '../tabletopProjection';

const RADIUS = 3;
const hexes = generateHexesInRadius(RADIUS);
const terrain: IHexTerrain[] = hexes.map(({ q, r }) => ({
  coordinate: { q, r },
  elevation: q === RADIUS ? -1 : q === -RADIUS ? 2 : 0,
  features:
    r === 0
      ? [{ type: TerrainType.Pavement, level: 0 }]
      : q > 0
        ? [
            { type: TerrainType.Building, level: 3 },
            { type: TerrainType.Mines, level: 1 },
          ]
        : [{ type: TerrainType.HeavyWoods, level: 1 }],
}));
const lookup = new Map(terrain.map((t) => [coordToKey(t.coordinate), t]));

const projection = createTabletopProjection(hexes, lookup, 0);

function renderLayer(withTabletop: boolean) {
  const requests: IBoardSurroundSceneryRequest[] = [];
  const renderScenery = (request: IBoardSurroundSceneryRequest) => {
    requests.push(request);
    return <circle data-scenery="stub" r={4} />;
  };
  const view = render(
    <svg>
      <BoardSurroundLayer
        hexes={hexes}
        terrainLookup={lookup}
        viewBox="-600 -600 1200 1200"
        tabletop={withTabletop ? projection : null}
        renderScenery={renderScenery}
      />
    </svg>,
  );
  return { ...view, requests };
}

describe('BoardSurroundLayer on the tabletop camera', () => {
  /** @spec docs/features/playing-a-battle.md */
  it('lays the ground wash on the land of the flat map, below its shade', () => {
    const { getByTestId } = renderLayer(false);
    const wash = getByTestId('board-surround-near').nextElementSibling;
    expect(wash?.getAttribute('fill')).toBe('url(#ground-wash)');
    expect(wash?.nextElementSibling).toBe(getByTestId('board-surround-shade'));
  });

  it('keeps the land of the Tabletop as calm as its board: plain colours', () => {
    const { getByTestId } = renderLayer(true);
    const surround = getByTestId('board-surround');
    const fills = Array.from(surround.querySelectorAll('[fill]'), (drawn) =>
      drawn.getAttribute('fill'),
    );
    expect(fills.length).toBeGreaterThan(10);
    for (const fill of fills) expect(fill).toMatch(/^#[0-9a-f]{6}$/);
  });

  it('drops the fixed border and glow for a quiet, inert landscape', () => {
    const { getByTestId, container } = renderLayer(true);
    const surround = getByTestId('board-surround');
    expect(surround.getAttribute('data-surround-mode')).toBe('tabletop');
    expect(surround.getAttribute('aria-hidden')).toBe('true');
    expect(surround.getAttribute('pointer-events')).toBe('none');
    expect(
      container.querySelector('[data-testid="board-surround-border"]'),
    ).toBeNull();
    expect(container.querySelector('filter')).toBeNull();
    expect(surround.querySelector('[tabindex],[role],[aria-label]')).toBeNull();
    expect(surround.querySelector('[data-testid^="hex-"]')).toBeNull();
    // Flat roofs and canopies are not stamped on the tabletop near field.
    expect(getByTestId('board-surround-near').querySelector('use')).toBeNull();
  });

  it('hands only land past the edge to the scenery, without what is hidden', () => {
    const { getByTestId, requests } = renderLayer(true);
    expect(requests.length).toBeGreaterThan(0);
    const boardKeys = new Set(hexes.map(coordToKey));
    for (const request of requests) {
      expect(request.occupied).toBe(false);
      expect(request.subdued).toBe(true);
      expect(boardKeys.has(coordToKey(request.hex))).toBe(false);
      expect(request.terrainLookup.has(coordToKey(request.hex))).toBe(true);
      for (const t of request.terrainLookup.values()) {
        expect(boardKeys.has(coordToKey(t.coordinate))).toBe(false);
        for (const f of t.features) {
          expect(f.type).not.toBe(TerrainType.Mines);
        }
      }
    }
    expect(
      getByTestId('board-surround-scenery').querySelectorAll(
        '[data-scenery="stub"]',
      ),
    ).toHaveLength(requests.length);
  });

  it('keeps the existing border when no tabletop projection is given', () => {
    const { getByTestId, requests } = renderLayer(false);
    expect(getByTestId('board-surround-border')).toBeTruthy();
    expect(
      getByTestId('board-surround').getAttribute('data-surround-mode'),
    ).toBeNull();
    expect(requests).toHaveLength(0);
  });
});
