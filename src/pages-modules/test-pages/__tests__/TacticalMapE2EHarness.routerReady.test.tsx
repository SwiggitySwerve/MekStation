import { render, screen } from '@testing-library/react';

import { ELEVATION_BADGE_MIN_ZOOM } from '@/components/gameplay/HexMapDisplay/HexMapDisplay.state';
import { buildMapViewBox } from '@/components/gameplay/HexMapDisplay/useMapInteraction.camera';
import TacticalMapE2EHarness from '@/pages-modules/test-pages/TacticalMapE2EHarness';
import { tacticalMapLargeTopdownLegibilityRadius } from '@/testing/tactical-map.large-topdown-legibility-scenario';
import { hexagonOf } from '@/utils/gameplay/boardShape';

// The router a statically optimised page sees: an empty query until the URL
// is parsed (`isReady`), then the real query.
const mockRouter: { isReady: boolean; query: Record<string, string> } = {
  isReady: false,
  query: {},
};
jest.mock('next/router', () => ({ useRouter: () => mockRouter }));

const mockMapRadii: number[] = [];
jest.mock('@/components/gameplay/HexMapDisplay/HexMapDisplay', () => ({
  HexMapDisplay: ({ size }: { size: { radius: number } }) => {
    mockMapRadii.push(size.radius);
    return null;
  },
}));

describe('TacticalMapE2EHarness before the router is ready', () => {
  beforeEach(() => {
    mockRouter.isReady = false;
    mockRouter.query = {};
    mockMapRadii.length = 0;
  });

  it('mounts the map only with the requested scenario', () => {
    // The map's default camera fits once, on its first map. Mounting it with
    // the default scenario before the query is parsed would fit a 3-hex board
    // and keep that camera on the requested 17-hex one.
    const { rerender } = render(<TacticalMapE2EHarness />);
    expect(mockMapRadii).toEqual([]);

    mockRouter.isReady = true;
    mockRouter.query = { scenario: 'large-topdown-legibility' };
    rerender(<TacticalMapE2EHarness />);

    expect(mockMapRadii.length).toBeGreaterThan(0);
    expect(new Set(mockMapRadii)).toEqual(
      new Set([tacticalMapLargeTopdownLegibilityRadius]),
    );
  });

  it('exposes the badge threshold and board width for the E2E spec', () => {
    // E2E specs may not import app modules, so the badge smoke test reads
    // these two values from the harness element.
    mockRouter.isReady = true;
    mockRouter.query = { scenario: 'large-topdown-legibility' };
    render(<TacticalMapE2EHarness />);

    const harness = screen.getByTestId('tactical-map-e2e-harness');
    expect(Number(harness.getAttribute('data-badge-min-zoom'))).toBe(
      ELEVATION_BADGE_MIN_ZOOM,
    );
    expect(Number(harness.getAttribute('data-board-width'))).toBe(
      buildMapViewBox(hexagonOf(tacticalMapLargeTopdownLegibilityRadius)).width,
    );
  });
});
