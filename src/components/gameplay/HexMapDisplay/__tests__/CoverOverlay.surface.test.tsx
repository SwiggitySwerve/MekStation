/**
 * Each tabletop cover mark stays on the visible part of its own tile, for
 * every camera heading and every step between neighbouring tiles.
 * @spec docs/features/playing-a-battle.md
 */
import { render, within } from '@testing-library/react';
import React from 'react';

import type { IHexCoordinate, IHexTerrain } from '@/types/gameplay';

import { HEX_HEIGHT, HEX_SIZE } from '@/constants/hexMap';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { coordToKey, hexDistance } from '@/utils/gameplay/hexMath';

import { CoverOverlay } from '../Overlays';
import { generateHexesInRadius } from '../renderHelpers';
import { TabletopProjectionContext } from '../TabletopContext';
import {
  createTabletopProjection,
  type ITabletopProjection,
} from '../tabletopProjection';

type Point = { readonly x: number; readonly y: number };

const APOTHEM = HEX_HEIGHT / 2;
const HEXES = generateHexesInRadius(2);
const HEADINGS = [0, 1, 2, 3, 4, 5] as const;
/** The board relief: level at each hex. A steeper board has lower levels. */
const RELIEFS: Record<string, (hex: IHexCoordinate) => number> = {
  level: () => 0,
  terraced: ({ q, r }) => (((q - r) % 3) + 3) % 3,
  rough: ({ q, r }) => (q * 7 + r * 11 + 40) % 5,
  'single cliff': ({ q, r }) => (q + r > 0 ? 2 : 0),
  pit: (hex) => (hexDistance(hex, { q: 0, r: 0 }) === 0 ? 0 : 1),
  spire: (hex) => (hexDistance(hex, { q: 0, r: 0 }) === 0 ? 1 : 0),
};

/** Signed distance from a hex edge: positive inside. */
function insideHex(point: Point, center: Point): number {
  const x = point.x - center.x;
  const y = point.y - center.y;
  return Math.min(
    ...HEADINGS.map((i) => {
      const angle = ((i * 60 + 30) * Math.PI) / 180;
      return APOTHEM - x * Math.cos(angle) - y * Math.sin(angle);
    }),
  );
}

function samples(path: Element): Point[] {
  const d = path.getAttribute('d')!;
  const corners = d
    .replace(/[MZ]/g, '')
    .split('L')
    .map((pair) => pair.split(',').map(Number))
    .map(([x, y]) => ({ x, y }));
  if (d.endsWith('Z')) corners.push(corners[0]);
  return corners.slice(1).flatMap((to, i) =>
    Array.from({ length: 13 }, (_, step) => ({
      x: corners[i].x + ((to.x - corners[i].x) * step) / 12,
      y: corners[i].y + ((to.y - corners[i].y) * step) / 12,
    })),
  );
}

function edgeLengths(path: Element): number[] {
  const points = samples(path);
  return Array.from({ length: points.length / 13 }, (_, i) => {
    const from = points[i * 13];
    const to = points[i * 13 + 12];
    return Math.hypot(to.x - from.x, to.y - from.y);
  });
}

function drawBoard(
  level: (hex: IHexCoordinate) => number,
  step: (typeof HEADINGS)[number],
  type: TerrainType,
) {
  const terrain = new Map<string, IHexTerrain>(
    HEXES.map((hex) => [
      coordToKey(hex),
      {
        coordinate: hex,
        elevation: level(hex),
        features: [{ type, level: type === TerrainType.HeavyWoods ? 2 : 1 }],
      },
    ]),
  );
  const projection: ITabletopProjection = createTabletopProjection(
    HEXES,
    terrain,
    step,
  );
  const { container } = render(
    <TabletopProjectionContext.Provider value={projection}>
      <svg>
        {HEXES.map((hex) => (
          <CoverOverlay
            key={coordToKey(hex)}
            hex={hex}
            terrain={terrain.get(coordToKey(hex))}
          />
        ))}
      </svg>
    </TabletopProjectionContext.Provider>,
  );
  return {
    projection,
    paths: (hex: IHexCoordinate) =>
      Array.from(
        within(container)
          .getByTestId(`cover-overlay-hex-${hex.q}-${hex.r}`)
          .querySelectorAll('path'),
      ),
  };
}

const CASES = Object.keys(RELIEFS).flatMap((relief) =>
  [TerrainType.LightWoods, TerrainType.HeavyWoods].map(
    (type) => [relief, type] as const,
  ),
);

describe('tabletop cover marks', () => {
  it.each(CASES)(
    'keep to their own visible face on %s ground with %s',
    (relief, type) => {
      for (const step of HEADINGS) {
        const { projection, paths } = drawBoard(RELIEFS[relief], step, type);
        for (const hex of HEXES) {
          const raised = HEXES.filter(
            (other) => projection.lift(other) > projection.lift(hex),
          );
          for (const path of paths(hex)) {
            const reach = Number(path.getAttribute('stroke-width')) / 2;
            for (const point of samples(path)) {
              expect(
                insideHex(point, projection.center(hex)),
              ).toBeGreaterThanOrEqual(reach);
              // A higher tile in front hides this ground. Never draw over it.
              for (const other of raised)
                expect(
                  insideHex(point, projection.center(other)),
                ).toBeLessThanOrEqual(-reach);
            }
          }
        }
      }
    },
  );

  it.each(CASES)(
    'keep every edge of the cover level readable on %s ground with %s',
    (relief, type) => {
      for (const step of HEADINGS) {
        const { paths } = drawBoard(RELIEFS[relief], step, type);
        for (const hex of HEXES) {
          const [keyline, rim, ...extra] = paths(hex);
          expect(extra).toEqual([]);
          expect(rim.getAttribute('d')).toBe(keyline.getAttribute('d'));
          const lengths = edgeLengths(rim);
          expect(lengths).toHaveLength(type === TerrainType.HeavyWoods ? 6 : 3);
          expect(Math.min(...lengths)).toBeGreaterThan(HEX_SIZE / 3);
        }
      }
    },
  );
});
