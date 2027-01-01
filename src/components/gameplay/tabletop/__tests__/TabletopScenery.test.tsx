/**
 * Tests: tabletop scenery art renders upright, non-interactive props drawn
 * from shared defs, and nothing on open ground.
 */
import { render } from '@testing-library/react';
import * as React from 'react';

import type {
  IHexTerrain,
  ITerrainFeature,
  MapIsometricRotationStep,
} from '@/types/gameplay';

import { TerrainType } from '@/types/gameplay';
import { coordToKey } from '@/utils/gameplay/hexMath';

import { generateHexesInRadius } from '../../HexMapDisplay/renderHelpers';
import { createTabletopProjection } from '../../HexMapDisplay/tabletopProjection';
import { TabletopScenery, TabletopSceneryDefs } from '../TabletopScenery';

const hexes = generateHexesInRadius(2);
const steps: readonly MapIsometricRotationStep[] = [0, 1, 2, 3, 4, 5];

function cell(q: number, r: number, feature?: ITerrainFeature): IHexTerrain {
  return {
    coordinate: { q, r },
    elevation: 0,
    features: feature ? [feature] : [],
  };
}

function draw(
  terrain: IHexTerrain | undefined,
  options: {
    step?: MapIsometricRotationStep;
    occupied?: boolean;
    subdued?: boolean;
  } = {},
) {
  const lookup = new Map<string, IHexTerrain>();
  if (terrain) lookup.set(coordToKey(terrain.coordinate), terrain);
  const projection = createTabletopProjection(hexes, lookup, options.step ?? 0);
  return render(
    <svg>
      <defs>
        <TabletopSceneryDefs />
      </defs>
      <TabletopScenery
        hex={terrain?.coordinate ?? { q: 0, r: 0 }}
        terrain={terrain}
        terrainLookup={lookup}
        projection={projection}
        occupied={options.occupied ?? false}
        subdued={options.subdued}
      />
    </svg>,
  );
}

const town = cell(1, -1, {
  type: TerrainType.Building,
  level: 1,
  constructionFactor: 15,
});
const forest = cell(0, 1, { type: TerrainType.HeavyWoods, level: 2 });

describe('TabletopScenery', () => {
  it('draws nothing for open ground or missing terrain', () => {
    expect(draw(cell(0, 0)).queryByTestId('tabletop-scenery')).toBeNull();
    expect(draw(undefined).queryByTestId('tabletop-scenery')).toBeNull();
  });

  it.each(steps)(
    'stands props upright and passes pointer events through at heading %d',
    (step) => {
      const { getByTestId, container } = draw(town, { step });
      const root = getByTestId('tabletop-scenery');
      expect(root.getAttribute('pointer-events')).toBe('none');
      expect(root.getAttribute('aria-hidden')).toBe('true');
      const projection = createTabletopProjection(hexes, new Map(), step);
      expect(root.firstElementChild?.getAttribute('transform')).toBe(
        projection.upright,
      );
      expect(root.querySelectorAll('polygon').length).toBeGreaterThan(4);
      expect(container.querySelectorAll('text')).toHaveLength(0);
    },
  );

  it('references only ids that the shared defs provide, each defined once', () => {
    const { container } = draw(forest);
    const ids = Array.from(container.querySelectorAll('defs [id]')).map(
      (el) => el.id,
    );
    expect(new Set(ids).size).toBe(ids.length);
    const uses = Array.from(
      container.querySelectorAll('[data-testid="tabletop-scenery"] use'),
    );
    expect(uses.length).toBeGreaterThan(4);
    for (const use of uses) {
      const href = use.getAttribute('href') ?? '';
      expect(ids).toContain(href.slice(1));
    }
    // Each tree also has a shadow, painted by a shared gradient.
    const paints = Array.from(
      container.querySelectorAll('[data-testid="tabletop-scenery"] [fill]'),
      (el) => /^url\(#(.+)\)$/.exec(el.getAttribute('fill')!)?.[1],
    ).filter((id) => id !== undefined);
    expect(paints).toHaveLength(uses.length);
    for (const id of paints) expect(ids).toContain(id);
  });

  it('keeps per-hex cost small', () => {
    for (let q = -2; q <= 2; q++) {
      for (const terrain of [
        cell(q, 0, {
          type: TerrainType.Building,
          level: 1,
          constructionFactor: 15,
        }),
        cell(q, 0, { type: TerrainType.HeavyWoods, level: 2 }),
        cell(q, 0, { type: TerrainType.HeavyIndustrial, level: 1 }),
      ]) {
        const view = draw(terrain);
        const root = view.getByTestId('tabletop-scenery');
        view.unmount();
        expect(root.querySelectorAll('*').length).toBeLessThan(90);
      }
    }
  });

  it('marks the outside apron subdued with fewer props', () => {
    const full = draw(forest).container.querySelector(
      '[data-testid="tabletop-scenery"]',
    )!;
    const quiet = draw(forest, { subdued: true }).container.querySelector(
      '[data-testid="tabletop-scenery"]',
    )!;
    expect(quiet.getAttribute('opacity')).not.toBeNull();
    expect(full.getAttribute('opacity')).toBeNull();
    expect(quiet.querySelectorAll('use').length).toBeLessThan(
      full.querySelectorAll('use').length,
    );
  });
});
