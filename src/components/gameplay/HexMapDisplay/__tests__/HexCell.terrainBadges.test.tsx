/**
 * Tests: quiet terrain and elevation badges on the illustrated board.
 *
 * @spec openspec/specs/terrain-rendering/spec.md
 *
 * The terrain art already shows woods, buildings, water, rough,
 * rubble and pavement, so their code labels stay in the DOM (and the
 * accessible name) without painting a white pill over the art. Terrain
 * the art cannot fully show still gets a small visible inscription.
 * Elevation moves to a compact dark corner tab.
 */

import { render } from '@testing-library/react';
import * as React from 'react';

import type { ITerrainFeature } from '@/types/gameplay';

import { TerrainType } from '@/types/gameplay/TerrainTypes';

import { ElevationBadge, TerrainBadge } from '../HexCell.terrainBadges';

function renderBadge(features: readonly ITerrainFeature[]) {
  return render(
    <svg>
      <TerrainBadge
        x={100}
        y={100}
        hex={{ q: 1, r: 0 }}
        terrainFeatures={features}
        projectionMode="topDown"
      />
    </svg>,
  );
}

function hasWhitePill(container: HTMLElement): boolean {
  return Array.from(container.querySelectorAll('rect')).some(
    (rect) => rect.getAttribute('fill')?.toLowerCase() === '#f8fafc',
  );
}

describe('TerrainBadge on illustrated terrain', () => {
  it('keeps the code for drawn terrain but paints no label over the art', () => {
    const { getByTestId, container } = renderBadge([
      { type: TerrainType.Building, level: 3 },
    ]);
    const badge = getByTestId('hex-terrain-label-1-0');
    expect(badge).toHaveTextContent('BLDG3');
    expect(badge).toHaveAttribute('data-terrain-badge', 'BLDG3');
    expect(badge).toHaveAttribute('data-terrain-badge-display', 'art');
    expect(badge.getAttribute('aria-label')).toMatch(/^Terrain /);
    expect(hasWhitePill(container)).toBe(false);
    expect(badge.querySelector('text, rect')).toBeNull();
    expect(badge.querySelector('desc')).toHaveTextContent('BLDG3');
  });

  it('keeps clear hexes free of visible labels', () => {
    const { getByTestId } = renderBadge([]);
    expect(getByTestId('hex-terrain-label-1-0')).toHaveAttribute(
      'data-terrain-badge-display',
      'art',
    );
  });

  it('inscribes terrain the art cannot show', () => {
    const { getByTestId, container } = renderBadge([
      { type: TerrainType.Smoke, level: 2 },
      { type: TerrainType.Building, level: 3 },
    ]);
    const badge = getByTestId('hex-terrain-label-1-0');
    expect(badge).toHaveAttribute('data-terrain-badge-display', 'inscribed');
    expect(badge.querySelector('[data-terrain-badge-ink] text')).toBeVisible();
    expect(badge.querySelector('desc')).toBeNull();
    expect(hasWhitePill(container)).toBe(false);
  });

  it('inscribes stacks deeper than the two drawn layers', () => {
    const { getByTestId } = renderBadge([
      { type: TerrainType.Pavement, level: 0 },
      { type: TerrainType.Building, level: 1 },
      { type: TerrainType.LightWoods, level: 1 },
    ]);
    expect(getByTestId('hex-terrain-label-1-0')).toHaveAttribute(
      'data-terrain-badge-display',
      'inscribed',
    );
  });
});

describe('ElevationBadge corner tab', () => {
  it('sits in the upper-left corner as a dark tab, not a white centre pill', () => {
    const { getByTestId, container } = render(
      <svg>
        <ElevationBadge
          x={100}
          y={100}
          hex={{ q: 1, r: 0 }}
          elevation={4}
          label="+4"
          projectionMode="topDown"
        />
      </svg>,
    );
    const badge = getByTestId('hex-elevation-label-1-0');
    expect(badge).toHaveTextContent('+4');
    expect(badge).toHaveAttribute('data-elevation-value', '4');
    expect(hasWhitePill(container)).toBe(false);
    const rect = container.querySelector('rect');
    expect(Number(rect?.getAttribute('x'))).toBeLessThan(100 - 10);
    expect(Number(rect?.getAttribute('y'))).toBeLessThan(100 - 24);
    expect(Number(rect?.getAttribute('height'))).toBeGreaterThan(3);
  });
});
