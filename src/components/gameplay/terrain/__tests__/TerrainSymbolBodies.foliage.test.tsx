/**
 * Printed trees stay readable against the woods ground on the flat maps.
 * @spec docs/features/playing-a-battle.md
 */
import { render } from '@testing-library/react';
import React from 'react';

import { TERRAIN_ART_BASE_FILLS } from '@/utils/terrain/terrainVisualMap';

import {
  mixTabletopColor,
  tabletopChannels,
} from '../../tabletop/tabletopColor';
import { variantCountFor } from '../TerrainCartography.model';
import { renderSymbolBody } from '../TerrainSymbolBodies';

/** Opacity TerrainSecondaryLayer gives printed woods. */
const PRINT_OPACITY = 0.75;

function luminance(color: string): number {
  const [r, g, b] = tabletopChannels(color).map((channel) => {
    const value = channel / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

describe.each(['light-woods', 'heavy-woods'] as const)('%s trees', (key) => {
  const ground = TERRAIN_ART_BASE_FILLS[key];

  function canopyFills(): string[] {
    const { container, unmount } = render(
      <svg>
        {Array.from({ length: variantCountFor(key) }, (_, variant) => (
          <g key={variant}>{renderSymbolBody[key](variant)}</g>
        ))}
      </svg>,
    );
    const fills = Array.from(
      container.querySelectorAll(
        '[data-shape] g > polygon, [data-shape] g > circle, [data-tree] > path[fill]',
      ),
    ).flatMap((node) => node.getAttribute('fill') ?? []);
    unmount();
    return Array.from(new Set(fills));
  }

  it('prints every canopy tone darker than the ground', () => {
    const fills = canopyFills();
    expect(fills.length).toBeGreaterThanOrEqual(4);
    for (const fill of fills) {
      const printed = mixTabletopColor(ground, fill, PRINT_OPACITY);
      const ratio = (luminance(ground) + 0.05) / (luminance(printed) + 0.05);
      expect(ratio).toBeGreaterThanOrEqual(1.35);
    }
  });

  it('keeps every canopy tone a cool green', () => {
    const [groundRed, , groundBlue] = tabletopChannels(ground);
    for (const fill of canopyFills()) {
      const [r, g, b] = tabletopChannels(fill);
      expect(g).toBeGreaterThan(r);
      expect(g).toBeGreaterThan(b);
      expect(b - r).toBeGreaterThan(groundBlue - groundRed + 25);
    }
  });
});
