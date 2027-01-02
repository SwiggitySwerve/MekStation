/**
 * Render-stability + native-listener tests for HexMapDisplay.
 *
 * Audit 2026-06-09 G cluster (remediation W5.1a):
 *
 *  - Inline arrow props (`onClick={() => …}`) defeated `HexCell`'s
 *    React.memo, so every camera pan/zoom event re-rendered the whole
 *    hex grid. The cell handlers must be referentially stable.
 *
 *  - Two parallel hooks computed `deriveIsometricTerrainOcclusionInfo`
 *    with identical inputs — the occlusion sweep must run once per
 *    input change, not twice.
 *
 *  - `e.preventDefault()` inside React `onWheel`/`onTouchMove` props is
 *    a no-op: React attaches those listeners passively at the root.
 *    The map must register non-passive NATIVE listeners on the SVG so
 *    wheel-zoom / touch-pan can actually cancel page scrolling.
 */

import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import React from 'react';
import '@testing-library/jest-dom';
import {
  GameSide,
  MovementType,
  TokenUnitType,
  type IUnitToken,
} from '@/types/gameplay';

import type { MapInteractionState } from '../useMapInteraction';

import { deriveIsometricTerrainOcclusionInfo } from '../projection';

// Counts every render that makes it PAST the memo boundary. The wrapper
// is itself memoized with default shallow-prop comparison, so the count
// only increases when HexMapDisplay hands the cell a fresh prop identity
// — exactly the defect under test.
const mockHexCellRenderCount = {
  byKey: new Map<string, number>(),
  count: 0,
};

function resetMockHexCellRenderCount(): void {
  mockHexCellRenderCount.count = 0;
  mockHexCellRenderCount.byKey.clear();
}

function hexRenderCountsSince(
  before: ReadonlyMap<string, number>,
): readonly string[] {
  return Array.from(mockHexCellRenderCount.byKey.entries())
    .filter(([key, count]) => count > (before.get(key) ?? 0))
    .map(([key]) => key)
    .sort();
}

jest.mock('../HexCell', () => {
  const ReactActual = jest.requireActual<typeof React>('react');
  const actual = jest.requireActual('../HexCell');
  const CountedHexCell = ReactActual.memo(function CountedHexCell(
    props: Record<string, unknown>,
  ) {
    const hex = props.hex as { q: number; r: number };
    const key = `${hex.q},${hex.r}`;
    mockHexCellRenderCount.count += 1;
    mockHexCellRenderCount.byKey.set(
      key,
      (mockHexCellRenderCount.byKey.get(key) ?? 0) + 1,
    );
    return ReactActual.createElement(actual.HexCell, props);
  });
  return { ...actual, HexCell: CountedHexCell };
});

// Counts the cells the board asks for, whether or not their memo then holds:
// the browser pays for the visit of every hex too.
let mockCellVisits = 0;
jest.mock('../HexMapDisplay.renderHexCell', () => {
  const actual = jest.requireActual<
    typeof import('../HexMapDisplay.renderHexCell')
  >('../HexMapDisplay.renderHexCell');
  return {
    ...actual,
    renderHexCell: (...args: Parameters<typeof actual.renderHexCell>) => {
      mockCellVisits += 1;
      return actual.renderHexCell(...args);
    },
  };
});

// Counts the cells that draw themselves, also when no prop of theirs changed.
let mockCellModels = 0;
jest.mock('../HexCell.renderModel', () => {
  const actual = jest.requireActual<typeof import('../HexCell.renderModel')>(
    '../HexCell.renderModel',
  );
  return {
    ...actual,
    buildHexCellRenderModel: (
      ...args: Parameters<typeof actual.buildHexCellRenderModel>
    ) => {
      mockCellModels += 1;
      return actual.buildHexCellRenderModel(...args);
    },
  };
});

jest.mock('../projection', () => {
  const actual = jest.requireActual('../projection');
  return {
    ...actual,
    deriveIsometricTerrainOcclusionInfo: jest.fn(
      actual.deriveIsometricTerrainOcclusionInfo,
    ),
  };
});

jest.mock('@/utils/gameplay/tacticalMapProjection', () => {
  const actual = jest.requireActual('@/utils/gameplay/tacticalMapProjection');
  return {
    ...actual,
    buildTacticalMapHexProjectionLookup: jest.fn(
      actual.buildTacticalMapHexProjectionLookup,
    ),
  };
});

import { boardHexes, hexagonOf } from '@/utils/gameplay/boardShape';
// Import AFTER the mocks so HexMapDisplay picks up the counted cell and
// the spied projection/occlusion sweeps.
// eslint-disable-next-line import/first
import { buildTacticalMapHexProjectionLookup } from '@/utils/gameplay/tacticalMapProjection';

// eslint-disable-next-line import/first
import { HexMapDisplay } from '../HexMapDisplay';

beforeEach(() => {
  resetMockHexCellRenderCount();
  (
    buildTacticalMapHexProjectionLookup as jest.MockedFunction<
      typeof buildTacticalMapHexProjectionLookup
    >
  ).mockClear();
});

function makeToken(overrides: Partial<IUnitToken> = {}): IUnitToken {
  return {
    unitId: 'unit-1',
    name: 'Test Mech',
    side: GameSide.Player,
    position: { q: 0, r: 0 },
    facing: 0,
    isSelected: false,
    isValidTarget: false,
    isActiveTarget: false,
    isDestroyed: false,
    designation: 'TM',
    unitType: TokenUnitType.Mech,
    ...overrides,
  } as IUnitToken;
}

describe('HexCell memo stability across camera events', () => {
  it('visits no hex when nothing on a hex changes', () => {
    let interaction: MapInteractionState | null = null;
    const tokens = [makeToken()];
    const board = (label: string) => (
      <HexMapDisplay
        size={hexagonOf(2)}
        tokens={tokens}
        selectedHex={null}
        // A page hands the map new handlers and drawings with each redraw.
        onTokenClick={() => undefined}
        onHexClick={() => undefined}
        svgOverlayChildren={<title>{label}</title>}
        onInteractionReady={(state) => {
          interaction = state;
        }}
      />
    );
    const { rerender } = render(board('one'));
    expect(mockCellVisits).toBeGreaterThan(0);
    mockCellVisits = 0;
    rerender(board('two'));
    act(() => {
      interaction!.panBy(15, -10);
    });
    expect(screen.getByText('two')).toBeInTheDocument();
    expect(mockCellVisits).toBe(0);
  });

  it('draws no hex again when a unit moves, only the tiles it leaves and enters', () => {
    const board = (q: number) => (
      <HexMapDisplay
        size={hexagonOf(2)}
        tokens={[makeToken({ position: { q, r: 0 } })]}
        selectedHex={null}
        projectionMode="tabletop"
      />
    );
    const { rerender } = render(board(0));
    expect(mockCellModels).toBeGreaterThan(0);
    mockCellModels = 0;
    rerender(board(1));
    expect(mockCellModels).toBe(0);
  });

  it('draws only the hexes in reach again when a unit is chosen, and every level from its ground', () => {
    const token = makeToken({ position: { q: 0, r: 0 } });
    const reach = [
      { q: 0, r: 0 },
      { q: 1, r: 0 },
    ];
    const hexTerrain = boardHexes(hexagonOf(2)).map((coordinate) => ({
      coordinate,
      elevation: coordinate.q === 0 ? 2 : 3,
      features: [],
    }));
    const board = (chosen: boolean) => (
      <HexMapDisplay
        size={hexagonOf(2)}
        tokens={[{ ...token, isSelected: chosen }]}
        selectedHex={chosen ? token.position : null}
        hexTerrain={hexTerrain}
        movementRange={
          chosen
            ? reach.map((hex) => ({
                hex,
                mpCost: 1,
                reachable: true,
                movementType: MovementType.Walk,
              }))
            : undefined
        }
      />
    );
    const { rerender } = render(board(false));
    expect(screen.getByTestId('hex-elevation-label--2-0')).toHaveAttribute(
      'data-elevation-label',
      '+3',
    );
    mockCellModels = 0;
    const before = new Map(mockHexCellRenderCount.byKey);
    rerender(board(true));

    expect(hexRenderCountsSince(before)).toEqual(['0,0', '1,0']);
    expect(mockCellModels).toBe(2);
    expect(screen.getByTestId('hex-elevation-label--2-0')).toHaveAttribute(
      'data-elevation-label',
      '+1',
    );
    expect(screen.queryByTestId('hex-elevation-label-0-2')).toBeNull();
  });

  it('does not re-render hex cells when the camera pans', () => {
    let interaction: MapInteractionState | null = null;
    render(
      <HexMapDisplay
        size={hexagonOf(2)}
        tokens={[makeToken()]}
        selectedHex={null}
        onInteractionReady={(state) => {
          interaction = state;
        }}
      />,
    );
    expect(interaction).not.toBeNull();

    const before = mockHexCellRenderCount.count;
    expect(before).toBeGreaterThan(0);

    act(() => {
      interaction!.panBy(15, -10);
    });
    act(() => {
      interaction!.zoomTo(1.3);
    });

    // The grid geometry did not change — memoized cells must be skipped.
    expect(mockHexCellRenderCount.count).toBe(before);
  });

  it('re-renders only the exited and entered hexes when hover moves on a large map', () => {
    render(
      <HexMapDisplay size={hexagonOf(18)} tokens={[]} selectedHex={null} />,
    );

    const firstHoverTarget = screen.getByTestId('hex-0-0');
    const secondHoverTarget = screen.getByTestId('hex-1-0');

    act(() => {
      fireEvent.mouseEnter(firstHoverTarget);
    });
    const countsAfterFirstHover = new Map(mockHexCellRenderCount.byKey);

    act(() => {
      fireEvent.mouseEnter(secondHoverTarget);
    });

    expect(hexRenderCountsSince(countsAfterFirstHover)).toEqual(['0,0', '1,0']);
    expect(screen.queryByTestId('hex-overlay-0-0')).not.toBeInTheDocument();
    expect(screen.getByTestId('hex-overlay-1-0')).toHaveAttribute(
      'data-hex-overlay-kind',
      'hover',
    );
  });

  it('keeps the tactical projection lookup stable across pure hover moves', () => {
    const projectionBuilder =
      buildTacticalMapHexProjectionLookup as jest.MockedFunction<
        typeof buildTacticalMapHexProjectionLookup
      >;

    render(
      <HexMapDisplay size={hexagonOf(18)} tokens={[]} selectedHex={null} />,
    );

    const built = projectionBuilder.mock.calls.length;

    act(() => {
      fireEvent.mouseEnter(screen.getByTestId('hex-0-0'));
    });
    act(() => {
      fireEvent.mouseEnter(screen.getByTestId('hex-1-0'));
    });

    expect(projectionBuilder).toHaveBeenCalledTimes(built);
  });
});

describe('isometric occlusion sweep consolidation', () => {
  it('runs deriveIsometricTerrainOcclusionInfo once per render pass', () => {
    const spy = deriveIsometricTerrainOcclusionInfo as jest.Mock;
    spy.mockClear();

    render(
      <HexMapDisplay
        size={hexagonOf(2)}
        tokens={[makeToken()]}
        selectedHex={null}
        projectionMode="isometric2d"
      />,
    );

    // Identical inputs must be swept exactly once — the by-unit map and
    // the info list are both derived from that single sweep.
    expect(spy).toHaveBeenCalledTimes(1);
  });
});

describe('non-passive native wheel/touch listeners', () => {
  it('cancels the default scroll on wheel events over the map', async () => {
    let interaction: MapInteractionState | null = null;
    render(
      <HexMapDisplay
        size={hexagonOf(2)}
        tokens={[]}
        selectedHex={null}
        onInteractionReady={(state) => {
          interaction = state;
        }}
      />,
    );
    const svg = screen.getByTestId('hex-grid');

    const wheelEvent = new WheelEvent('wheel', {
      bubbles: true,
      cancelable: true,
      deltaY: 100,
      clientX: 10,
      clientY: 10,
    });
    act(() => {
      svg.dispatchEvent(wheelEvent);
    });

    // preventDefault must take effect — only a non-passive listener can
    // cancel the page scroll that would otherwise accompany the zoom.
    expect(wheelEvent.defaultPrevented).toBe(true);
    // And the zoom handler genuinely ran (deltaY > 0 zooms out). The
    // zoom is committed once the wheel burst goes quiet.
    await waitFor(() => expect(interaction!.zoom).toBeLessThan(1));
  });

  it('cancels the default scroll on touchmove events over the map', () => {
    render(
      <HexMapDisplay size={hexagonOf(2)} tokens={[]} selectedHex={null} />,
    );
    const svg = screen.getByTestId('hex-grid');

    // jsdom has no TouchEvent constructor by default — synthesize a
    // plain cancelable event and graft an empty `touches` list on it.
    const touchMoveEvent = new Event('touchmove', {
      bubbles: true,
      cancelable: true,
    });
    Object.defineProperty(touchMoveEvent, 'touches', { value: [] });
    act(() => {
      svg.dispatchEvent(touchMoveEvent);
    });

    expect(touchMoveEvent.defaultPrevented).toBe(true);
  });
});
