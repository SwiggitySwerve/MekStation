/**
 * Cliff materials on the isometric map: only a real drop shows earth or stone.
 * @spec docs/features/playing-a-battle.md
 */
import { render, screen } from '@testing-library/react';
import React from 'react';

import type { IHexTerrain, ITerrainFeature } from '@/types/gameplay';

import { HEX_SIZE } from '@/constants/hexMap';
import { TerrainType } from '@/types/gameplay';

import type { IsometricSceneLayerProps } from '../HexMapDisplay.isometricSceneLayer';

import { tabletopChannels } from '../../tabletop/tabletopColor';
import { surfaceKindFor } from '../../tabletop/TabletopTile.surface';
import { TerrainArtLayer } from '../../terrain/TerrainArtLayer';
import {
  getIsometricElevationStackMetrics,
  IsometricElevationStack,
} from '../HexCell.isometricStack';
import { buildIsometricSceneItems } from '../HexMapDisplay.isometric';
import { IsometricSceneLayer } from '../HexMapDisplay.isometricSceneLayer';
import { IsometricHeading } from '../TabletopContext';

const CENTER = { q: 0, r: 0 };
/** The hex across each face, listed as the scene names its faces. */
const ACROSS = {
  east: { q: 1, r: 0 },
  southeast: { q: 0, r: 1 },
  southwest: { q: -1, r: 1 },
  west: { q: -1, r: 0 },
  northwest: { q: 0, r: -1 },
  northeast: { q: 1, r: -1 },
} as const;

function tile(
  { q, r }: { readonly q: number; readonly r: number },
  elevation: number,
  ...features: ITerrainFeature[]
): IHexTerrain {
  return { coordinate: { q, r }, elevation, features };
}

function facesOf(rows: readonly IHexTerrain[], rotationStep = 0) {
  return buildIsometricSceneItems({
    isIsometricView: true,
    renderedHexes: [CENTER],
    tokens: [],
    terrainLookup: new Map(
      rows.map((row) => [`${row.coordinate.q},${row.coordinate.r}`, row]),
    ),
    rotationStep,
    foregroundUnitIds: new Set(),
  }).flatMap((item) => (item.kind === 'hexExtrusionFace' ? [item] : []));
}

function luminance(color: string): number {
  const [r, g, b] = tabletopChannels(color).map((channel) => {
    const value = channel / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (high + 0.05) / (low + 0.05);
}

const GROUNDS: readonly (readonly [string, ITerrainFeature])[] = [
  ['clear', { type: TerrainType.Clear, level: 0 }],
  ['light woods', { type: TerrainType.LightWoods, level: 1 }],
  ['heavy woods', { type: TerrainType.HeavyWoods, level: 2 }],
  ['water', { type: TerrainType.Water, level: 1 }],
  ['sand', { type: TerrainType.Sand, level: 1 }],
];

describe('isometric cliff material', () => {
  it.each(GROUNDS)('shows warm earth under raised %s', (_name, feature) => {
    const faces = facesOf([tile(CENTER, 2, feature)]);
    expect(faces).toHaveLength(2);
    for (const { fill } of faces) {
      const [r, g, b] = tabletopChannels(fill);
      expect(r).toBeGreaterThan(g);
      expect(g).toBeGreaterThan(b);
      expect(
        contrast(fill, surfaceKindFor([feature]).fill),
      ).toBeGreaterThanOrEqual(1.6);
    }
  });

  it('keeps the same light on screen at every camera heading', () => {
    const lit = [0, 1, 2, 3, 4, 5].map((step) =>
      facesOf([tile(CENTER, 2)], step).map(({ fill }) => fill),
    );
    expect(new Set(lit.map((fills) => fills.join())).size).toBe(1);
    expect(luminance(lit[0][1])).toBeGreaterThan(luminance(lit[0][0]) * 1.3);
  });

  it('shows neutral stone for the sides of a building', () => {
    const [face] = facesOf([
      tile(CENTER, 0, { type: TerrainType.Building, level: 3 }),
    ]);
    const channels = tabletopChannels(face.fill);
    expect(Math.max(...channels) - Math.min(...channels)).toBeLessThan(16);
  });

  it.each([0, 1, 2, 3, 4, 5])(
    'paints only the faces that drop at heading %i',
    (step) => {
      const level = Object.values(ACROSS).map((hex) => tile(hex, 2));
      for (const { fill } of facesOf([tile(CENTER, 2), ...level], step)) {
        expect(fill).toBe('none');
      }
      for (const { face } of facesOf([tile(CENTER, 2)], step)) {
        const rows = Object.entries(ACROSS).map(([id, hex]) =>
          tile(hex, id === face.id ? 1 : 2),
        );
        const painted = facesOf([tile(CENTER, 2), ...rows], step).filter(
          ({ fill }) => fill !== 'none',
        );
        expect(painted.map((item) => item.face.id)).toEqual([face.id]);
      }
    },
  );
});

describe('isometric side outlines', () => {
  it.each([0, 1, 2, 3, 4, 5] as const)(
    'keeps real steps visible inside the higher tile when the next tile paints at heading %i',
    (step) => {
      const own = tile(CENTER, 2);
      const across = Object.values(ACROSS).map((hex) => tile(hex, 1));
      const rows = [own, ...across];
      const terrainLookup = new Map(
        rows.map((row) => [`${row.coordinate.q},${row.coordinate.r}`, row]),
      );
      const { container, rerender } = render(
        <svg>
          <IsometricHeading.Provider value={step}>
            {rows.map((row, index) => (
              <TerrainArtLayer
                key={index}
                hex={row.coordinate}
                terrain={row}
                terrainLookup={terrainLookup}
              />
            ))}
          </IsometricHeading.Provider>
        </svg>,
      );
      const owner = screen.getByTestId('terrain-art-0-0');
      const sides = owner.querySelectorAll('[data-isometric-step]');
      expect(sides).toHaveLength(2);
      const faces = facesOf(rows, step);
      const width = (side: Element) => {
        const radii = side
          .getAttribute('points')!
          .split(' ')
          .map((pair) => {
            const [x, y] = pair.split(',').map(Number);
            return Math.hypot(x, y);
          });
        expect(Math.max(...radii)).toBeCloseTo(HEX_SIZE, 2);
        return HEX_SIZE - Math.min(...radii);
      };
      const firstDrop = Array.from(sides, width);
      Array.from(sides).forEach((side, index) => {
        expect(side).toHaveAttribute(
          'data-isometric-step',
          faces[index].face.id,
        );
        expect(side).toHaveAttribute('fill', faces[index].fill);
        expect(side).toHaveAttribute('pointer-events', 'none');
        // At 390 px, a narrower band collapses into the grid outline.
        expect(firstDrop[index]).toBeGreaterThan(HEX_SIZE * 0.18);
      });
      expect(container.querySelectorAll('[data-isometric-step]')).toHaveLength(
        2,
      );
      const flat = new Map(
        Array.from(terrainLookup, ([key, row]) => [
          key,
          { ...row, elevation: 2 },
        ]),
      );
      const draw = (
        heading: typeof step | null,
        lookup: typeof terrainLookup,
      ) => (
        <svg>
          <IsometricHeading.Provider value={heading}>
            <TerrainArtLayer
              hex={CENTER}
              terrain={own}
              terrainLookup={lookup}
            />
          </IsometricHeading.Provider>
        </svg>
      );
      const lower = new Map(terrainLookup);
      for (const [key, row] of lower) {
        if (row !== own) lower.set(key, { ...row, elevation: 0 });
      }
      rerender(draw(step, lower));
      const secondDrop = Array.from(
        container.querySelectorAll('[data-isometric-step]'),
        width,
      );
      expect(secondDrop).toHaveLength(2);
      secondDrop.forEach((depth, index) => {
        expect(depth).toBeGreaterThan(firstDrop[index] + 1);
        expect(depth).toBeLessThan(HEX_SIZE * 0.3);
      });
      rerender(draw(step, flat));
      expect(container.querySelector('[data-isometric-step]')).toBeNull();
      rerender(draw(null, terrainLookup));
      expect(container.querySelector('[data-isometric-step]')).toBeNull();
    },
  );

  it('outlines a real drop and leaves level ground unmarked', () => {
    // Heading 0 shows the edges towards (0,1) and (-1,1); only the first drops.
    const items = facesOf([
      tile(CENTER, 2),
      tile(ACROSS.southeast, 1),
      tile(ACROSS.southwest, 2),
    ]);
    const props = {
      items,
      events: [],
      tokens: [],
      isometricOcclusionUnitIds: new Set(),
      movementAnimationsByUnit: new Map(),
      occlusionInfosByUnit: new Map(),
      tacticalMapProjectionLookup: new Map(),
      onTokenClick: () => undefined,
      onTokenDoubleClick: () => undefined,
      renderHexCell: () => null,
    } as unknown as IsometricSceneLayerProps;
    render(
      <svg>
        <IsometricSceneLayer {...props} />
      </svg>,
    );
    const stroke = (id: string) =>
      screen
        .getByTestId(`isometric-extrusion-face-0-0-${id}`)
        .getAttribute('stroke');
    expect(stroke('southeast')).toBe('#0f172a');
    expect(stroke('southwest')).toBe('none');
  });
});

describe('isometric level lines', () => {
  function layer(occludes: boolean) {
    const stackMetrics = getIsometricElevationStackMetrics({
      isIsometricTile: true,
      elevation: 2,
    });
    const { unmount } = render(
      <svg>
        <IsometricElevationStack
          x={0}
          y={0}
          hex={CENTER}
          stackMetrics={stackMetrics}
          isometricOccluderInfo={
            occludes
              ? {
                  occluderHex: CENTER,
                  occluderElevation: 2,
                  rotationStep: 0,
                  occludedUnitIds: ['hidden'],
                  reasons: ['elevation'],
                }
              : undefined
          }
        />
      </svg>,
    );
    const stack = screen.getByTestId('hex-elevation-stack-0-0');
    const path = stack.querySelector('path');
    const result = {
      pointer: stack.getAttribute('pointer-events'),
      fill: path?.getAttribute('fill') ?? '',
      stroke: path?.getAttribute('stroke') ?? '',
      dash: path?.getAttribute('stroke-dasharray'),
    };
    unmount();
    return result;
  }

  it('uses earth ink and lets the pointer through', () => {
    const { pointer, fill, stroke } = layer(false);
    expect(pointer).toBe('none');
    for (const color of [fill, stroke]) {
      const [r, g, b] = tabletopChannels(color);
      expect(r).toBeGreaterThan(g);
      expect(g).toBeGreaterThan(b);
    }
  });

  it('keeps the blue dashed cue where a unit may be hidden', () => {
    expect(layer(true)).toMatchObject({ stroke: '#38bdf8', dash: '4 3' });
  });
});
