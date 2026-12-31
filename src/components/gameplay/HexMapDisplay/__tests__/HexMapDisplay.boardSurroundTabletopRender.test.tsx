import { render } from '@testing-library/react';
import React from 'react';

import type { IHexCoordinate, IHexTerrain } from '@/types/gameplay';

import { TerrainType } from '@/types/gameplay';
import { coordToKey } from '@/utils/gameplay/hexMath';

import type {
  IBoardSurroundSceneryRequest,
  ITabletopSurroundProjection,
} from '../HexMapDisplay.boardSurroundTabletop';

import { BoardSurroundLayer } from '../HexMapDisplay.boardSurroundLayer';
import { generateHexesInRadius } from '../renderHelpers';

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

const projection: ITabletopSurroundProjection = {
  rotationStep: 0,
  levelHeight: 7.33,
  lift: (hex: IHexCoordinate) =>
    (lookup.get(coordToKey(hex))?.elevation ?? 0) * 7.33,
  offset: (hex: IHexCoordinate) => ({
    x: 0,
    y: (-(lookup.get(coordToKey(hex))?.elevation ?? 0) * 7.33) / 0.76,
  }),
};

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
  it.each([true, false])(
    'continues the ground wash below the distant shade with tabletop=%s',
    (tabletop) => {
      const { getByTestId } = renderLayer(tabletop);
      const near = getByTestId('board-surround-near');
      const shade = getByTestId('board-surround-shade');
      expect(near.nextElementSibling?.getAttribute('fill')).toBe(
        'url(#ground-wash)',
      );
      expect(near.nextElementSibling?.nextElementSibling).toBe(shade);
    },
  );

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
    const far = getByTestId('board-surround-far');
    expect(far.getAttribute('fill')).toMatch(/^url\(#.+\)$/);
    const contact = getByTestId('board-surround-contact');
    expect(Number(contact.getAttribute('stroke-opacity'))).toBeLessThan(0.25);
  });

  it('covers holes under lowered terrain and hands safe props to scenery', () => {
    const { getByTestId, requests } = renderLayer(true);
    const pits = getByTestId('board-surround-pits');
    expect(
      pits.querySelector('[data-pit="lowered"]')?.getAttribute('d'),
    ).toMatch(/^M/);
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
