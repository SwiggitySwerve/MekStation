/**
 * Subdued firing arcs: while a movement range owns the cell colours, the arc
 * overlay keeps a few directional shapes per arc and drops its fills and
 * text badges, so movement-cost chips stay readable.
 *
 * @spec openspec/specs/tactical-map-interface/spec.md
 */

import '@testing-library/jest-dom';
import { render, screen } from '@testing-library/react';

import type { IHexCoordinate } from '@/types/gameplay';

import { projectMapPoint } from '@/components/gameplay/HexMapDisplay/projection';
import { generateHexesInRadius } from '@/components/gameplay/HexMapDisplay/renderHelpers';
import { TabletopProjectionContext } from '@/components/gameplay/HexMapDisplay/TabletopContext';
import { createTabletopProjection } from '@/components/gameplay/HexMapDisplay/tabletopProjection';
import { Facing } from '@/types/gameplay';

import {
  FiringArcOverlay,
  areFiringArcOverlayPropsEqual,
  type FiringArcOverlayProps,
} from '../FiringArcOverlay';

const origin: IHexCoordinate = { q: 0, r: 0 };
const unit = {
  unitId: 'atlas',
  coord: origin,
  facing: Facing.North,
  prone: false,
};
const wideHexes = generateHexesInRadius(12);

function renderOverlay(props: Partial<FiringArcOverlayProps> = {}) {
  return render(
    <svg>
      <FiringArcOverlay
        unit={unit}
        hexes={wideHexes}
        maxRange={12}
        {...props}
      />
    </svg>,
  );
}

function testIdKeys(pattern: RegExp, prefix: string): string[] {
  return screen
    .queryAllByTestId(pattern)
    .map((element) =>
      (element.getAttribute('data-testid') ?? '').slice(prefix.length),
    )
    .sort();
}

// Front-arc keys the default mode badges at text zoom for a facing: the
// representative sample subdued mode keeps.
function frontKeysFor(facing: Facing): string[] {
  const { unmount } = render(
    <svg>
      <FiringArcOverlay
        unit={{ ...unit, facing }}
        hexes={wideHexes}
        maxRange={12}
        visibleArcs={['front']}
        testId="reference-overlay"
      />
    </svg>,
  );
  const keys = testIdKeys(/^firing-arc-label-/, 'firing-arc-label-');
  unmount();
  return keys;
}

function arcCounts(): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const element of screen.queryAllByTestId(/^firing-arc-hex-/)) {
    const arc = element.getAttribute('data-arc') ?? '';
    counts[arc] = (counts[arc] ?? 0) + 1;
  }
  return counts;
}

describe('FiringArcOverlay subdued presentation', () => {
  it('keeps at most four directional shapes per arc with no fills or text badges', () => {
    renderOverlay({ subdued: true });

    const overlay = screen.getByTestId('firing-arc-overlay');
    expect(overlay).toHaveAttribute('data-arc-presentation', 'subdued');
    expect(overlay).toHaveAttribute('pointer-events', 'none');

    expect(arcCounts()).toEqual({
      front: 4,
      'left-side': 4,
      'right-side': 4,
      rear: 4,
    });
    expect(screen.queryAllByTestId(/^firing-arc-fill-/)).toHaveLength(0);
    expect(screen.queryAllByTestId(/^firing-arc-label-/)).toHaveLength(0);
    expect(overlay.querySelectorAll('text')).toHaveLength(0);

    const hexKeys = testIdKeys(/^firing-arc-hex-/, 'firing-arc-hex-');
    for (const element of screen.getAllByTestId(/^firing-arc-hex-/)) {
      const key = (element.getAttribute('data-testid') ?? '').slice(
        'firing-arc-hex-'.length,
      );
      const arc = element.getAttribute('data-arc');
      expect(
        screen.getByTestId(`firing-arc-shape-${arc}-${key}`),
      ).toBeInTheDocument();
    }
    expect(screen.getAllByTestId(/^firing-arc-shape-/)).toHaveLength(
      hexKeys.length,
    );
  });

  it.each([0, 1, 2, 3, 4, 5] as const)(
    'keeps the arc mark off the cost at tabletop camera step %i',
    (step) => {
      const hex = { q: 0, r: -1 };
      const projection = createTabletopProjection(
        [origin, hex],
        new Map(),
        step,
      );
      render(
        <TabletopProjectionContext.Provider value={projection}>
          <svg>
            <FiringArcOverlay unit={unit} hexes={[hex]} maxRange={2} subdued />
          </svg>
        </TabletopProjectionContext.Provider>,
      );
      const mark = screen.getByTestId('firing-arc-shape-front-0,-1');
      const vertices = Array.from(
        (mark.getAttribute('d') ?? '').matchAll(/[ML] ([-\d.e]+) ([-\d.e]+)/g),
      );
      expect(vertices).toHaveLength(3);
      const center = projection.screen(hex);
      for (const [, x, y] of vertices) {
        const point = projectMapPoint(
          { x: Number(x), y: Number(y) },
          'tabletop',
          step,
        );
        // The upright chip is at most 29 units wide for a two-digit cost.
        // Keep the mark between it and the sloping outer edge of the tile.
        expect(point.x - center.x).toBeGreaterThan(15);
        expect(point.x - center.x).toBeLessThan(35);
        expect(Math.abs(point.y - center.y)).toBeLessThan(9);
      }
    },
  );

  it('samples the same representative hexes the default mode badges', () => {
    const { unmount } = renderOverlay({ zoom: 1 });
    const badgeKeys = testIdKeys(/^firing-arc-label-/, 'firing-arc-label-');
    unmount();

    renderOverlay({ subdued: true, zoom: 1 });
    expect(testIdKeys(/^firing-arc-hex-/, 'firing-arc-hex-')).toEqual(
      badgeKeys,
    );
  });

  it('keeps the directional shapes below the text zoom threshold', () => {
    renderOverlay({ subdued: true, zoom: 0.4 });

    expect(screen.getAllByTestId(/^firing-arc-shape-/)).toHaveLength(16);
    expect(screen.queryAllByTestId(/^firing-arc-label-/)).toHaveLength(0);
  });

  it('respects visible arcs, facing and enabled', () => {
    const { rerender } = renderOverlay({
      subdued: true,
      visibleArcs: ['front'],
    });
    expect(arcCounts()).toEqual({ front: 4 });
    const northFront = testIdKeys(/^firing-arc-hex-/, 'firing-arc-hex-');
    expect(northFront).toEqual(frontKeysFor(Facing.North));

    rerender(
      <svg>
        <FiringArcOverlay
          unit={{ ...unit, facing: Facing.South }}
          hexes={wideHexes}
          maxRange={12}
          visibleArcs={['front']}
          subdued
        />
      </svg>,
    );
    const southFront = testIdKeys(/^firing-arc-hex-/, 'firing-arc-hex-');
    expect(southFront).toHaveLength(4);
    expect(southFront).toEqual(frontKeysFor(Facing.South));
    expect(southFront).not.toEqual(northFront);

    rerender(
      <svg>
        <FiringArcOverlay
          unit={unit}
          hexes={wideHexes}
          maxRange={12}
          enabled={false}
          subdued
        />
      </svg>,
    );
    expect(screen.queryAllByTestId(/^firing-arc-hex-/)).toHaveLength(0);
  });

  it('leaves the default presentation unmarked and fully shaded', () => {
    renderOverlay({ subdued: false });

    expect(screen.getByTestId('firing-arc-overlay')).not.toHaveAttribute(
      'data-arc-presentation',
    );
    const hexCount = screen.getAllByTestId(/^firing-arc-hex-/).length;
    expect(hexCount).toBeGreaterThan(16);
    expect(screen.getAllByTestId(/^firing-arc-fill-/)).toHaveLength(hexCount);
  });

  it('rerenders when subdued changes and treats an omitted flag as false', () => {
    const base: FiringArcOverlayProps = {
      unit,
      hexes: wideHexes,
      maxRange: 12,
    };

    expect(
      areFiringArcOverlayPropsEqual(base, { ...base, subdued: false }),
    ).toBe(true);
    expect(
      areFiringArcOverlayPropsEqual(base, { ...base, subdued: true }),
    ).toBe(false);
  });
});
