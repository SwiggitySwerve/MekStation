/**
 * Each cover mark stays inside its own tile, for every view and camera
 * heading. On the tabletop it also keeps to the part of the face in view.
 * @spec docs/features/playing-a-battle.md
 */
import { render, within } from '@testing-library/react';
import React from 'react';

import type { IHexCoordinate, IHexTerrain } from '@/types/gameplay';

import { HEX_HEIGHT, HEX_SIZE } from '@/constants/hexMap';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { coordToKey, hexDistance } from '@/utils/gameplay/hexMath';

import { CoverOverlay } from '../Overlays';
import { projectMapPoint } from '../projection';
import { generateHexesInRadius, hexToPixel } from '../renderHelpers';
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

describe('flat cover marks', () => {
  const drawFlat = (step: (typeof HEADINGS)[number], type: TerrainType) => {
    const { container } = render(
      <svg>
        {HEXES.map((hex) => (
          <CoverOverlay
            key={coordToKey(hex)}
            hex={hex}
            rotationStep={step}
            terrain={{
              coordinate: hex,
              elevation: 0,
              features: [{ type, level: 1 }],
            }}
          />
        ))}
      </svg>,
    );
    return (hex: IHexCoordinate) =>
      Array.from(
        within(container)
          .getByTestId(`cover-overlay-hex-${hex.q}-${hex.r}`)
          .querySelectorAll('path'),
      );
  };

  it.each(
    HEADINGS.flatMap((step) =>
      [TerrainType.LightWoods, TerrainType.HeavyWoods].map(
        (type) => [step, type] as const,
      ),
    ),
  )('match level tabletop marks at heading %i with %s', (step, type) => {
    const flat = drawFlat(step, type);
    const { projection, paths } = drawBoard(() => 0, step, type);
    for (const hex of HEXES) {
      const drawn = flat(hex);
      const raised = paths(hex);
      expect(drawn).toHaveLength(2);
      const center = hexToPixel(hex);
      const lifted = projection.center(hex);
      drawn.forEach((path, layer) => {
        const width = Number(path.getAttribute('stroke-width'));
        expect(width).toBe(Number(raised[layer].getAttribute('stroke-width')));
        const points = samples(path);
        const expected = samples(raised[layer]);
        expect(points).toHaveLength(expected.length);
        for (const point of points) {
          // Ground stays bare between the marks of neighbouring tiles.
          expect(insideHex(point, center)).toBeGreaterThan(width);
          const x = point.x - center.x + lifted.x;
          const y = point.y - center.y + lifted.y;
          const gaps = expected.map((to) => Math.hypot(to.x - x, to.y - y));
          expect(Math.min(...gaps)).toBeLessThan(0.01);
        }
      });
    }
  });

  it.each(HEADINGS)(
    'keep partial cover on the three lower edges at isometric heading %i',
    (step) => {
      const flat = drawFlat(step, TerrainType.LightWoods);
      for (const hex of HEXES) {
        const center = hexToPixel(hex);
        const [, rim] = flat(hex);
        const points = samples(rim);
        expect(points).toHaveLength(3 * 13);
        const middle = projectMapPoint(center, 'isometric2d', step);
        for (const point of points)
          expect(
            projectMapPoint(point, 'isometric2d', step).y,
          ).toBeGreaterThanOrEqual(middle.y - 0.01);
      }
    },
  );
});
