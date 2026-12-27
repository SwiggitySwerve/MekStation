/**
 * Per-change smoke tests for `add-minimap-and-camera-controls`.
 *
 * Covers the zoom and pan hook, the minimap geometry, and the callbacks of
 * unit double-click and minimap click.
 */

import {
  act,
  fireEvent,
  render,
  renderHook,
  screen,
} from '@testing-library/react';
import React from 'react';
import '@testing-library/jest-dom';
import {
  HINT_STORAGE_KEY,
  HotkeyHelpOverlay,
  HotkeyHintBadge,
} from '@/components/gameplay/help/HotkeyHelpOverlay';
import { useMapInteraction } from '@/components/gameplay/HexMapDisplay/useMapInteraction';
import { Minimap } from '@/components/gameplay/minimap/Minimap';
import {
  minimapPixelToWorld,
  viewportRectOnMinimap,
  worldBoundsForRadius,
  worldToMinimapPixel,
  MINIMAP_SIZE,
} from '@/components/gameplay/minimap/minimapGeometry';
import { HEX_WIDTH } from '@/constants/hexMap';
import { useCameraControls } from '@/hooks/useCameraControls';
import { GameSide, TokenUnitType, type IUnitToken } from '@/types/gameplay';

// =============================================================================
// Helpers
// =============================================================================

/**
 * Mount `useMapInteraction` and hand its viewport ref an 800 by 800 SVG.
 * jsdom measures 0x0, which would stop the cursor-anchor math.
 */
function setupInteraction(radius: number) {
  const result = renderHook(() => useMapInteraction(radius));
  if (!result.result.current.viewportSizerRef.current) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.getBoundingClientRect = () => new DOMRect(0, 0, 800, 800);
    // Set after the render, so the hook's observer is not attached to it.
    (
      result.result.current
        .viewportSizerRef as React.MutableRefObject<SVGSVGElement>
    ).current = svg;
  }
  return result;
}

/**
 * Unit-token fixture factory — deterministic ids keyed by q/r so the
 * minimap dots are addressable via `data-testid=minimap-dot-<id>`.
 */
function tokenAt(q: number, r: number, side = GameSide.Player): IUnitToken {
  return {
    unitId: `u-${q}-${r}`,
    name: `Unit ${q}/${r}`,
    side,
    position: { q, r },
    facing: 0,
    isSelected: false,
    isValidTarget: false,
    isActiveTarget: false,
    isDestroyed: false,
    designation: 'TST',
    unitType: TokenUnitType.Mech,
  };
}

// =============================================================================
// 10.1 — zoomTo cursor-anchor (pure math)
// =============================================================================

describe('zoomTo cursor anchor (task 10.1)', () => {
  it('keeps cursor hex world point stable within 1px when zooming', () => {
    const { result } = setupInteraction(7);
    // Seed a non-trivial zoom so the before/after math differs.
    act(() => {
      result.current.zoomTo(1.0, { x: 400, y: 400 });
    });
    const before = {
      pan: { ...result.current.pan },
      zoom: result.current.zoom,
    };

    // Zoom in at cursor offset (600, 400) — 200px right of center.
    act(() => {
      result.current.zoomTo(1.5, { x: 600, y: 400 });
    });
    const after = { pan: { ...result.current.pan }, zoom: result.current.zoom };

    // Validate the invariant: the world point under the cursor
    // should be (approximately) the same before and after. The
    // rendered viewBox (see `transformedViewBox`) is:
    //   x = vb.x - pan.x*scale + (vb.width - vb.width*scale)/2
    //   width = vb.width * scale   where scale = 1/zoom
    // and the svg draws it xMidYMid meet: k = min(rectW/width,
    // rectH/height) screen px per world unit, letterboxed on one axis,
    // so worldAtCursor = x + (cursor.x - (rectW - width*k)/2) / k.
    const vb = result.current.viewBox;
    const cursorX = 600;
    const rectW = 800;
    const rectH = 800;
    const fit = (zoom: number): number =>
      Math.min((rectW * zoom) / vb.width, (rectH * zoom) / vb.height);
    const worldAt = (zoom: number, panX: number): number => {
      const scale = 1 / zoom;
      const width = vb.width * scale;
      const x = vb.x - panX * scale + (vb.width - width) / 2;
      const k = fit(zoom);
      return x + (cursorX - (rectW - width * k) / 2) / k;
    };
    const worldBefore = worldAt(before.zoom, before.pan.x);
    const worldAfter = worldAt(after.zoom, after.pan.x);
    // Convert world delta → screen pixels at the final zoom. Spec
    // "within 1px" refers to screen-space, which is what users see.
    const worldPerPx = 1 / fit(after.zoom);
    const screenDelta = Math.abs(worldAfter - worldBefore) / worldPerPx;
    expect(screenDelta).toBeLessThan(1);
    // Zoom actually changed.
    expect(after.zoom).toBeGreaterThan(before.zoom);
  });

  it('clamps manual zoom to [0.3, 3.0]', () => {
    const { result } = setupInteraction(7);
    act(() => {
      result.current.zoomTo(0.05);
    });
    expect(result.current.zoom).toBeCloseTo(0.3, 5);
    act(() => {
      result.current.zoomTo(5);
    });
    expect(result.current.zoom).toBeCloseTo(3.0, 5);
  });
});

// =============================================================================
// 10.2 — centerOn places hex at viewport center
// =============================================================================

describe('centerOn (task 10.2)', () => {
  it('snaps pan to center on the target hex when animate=false', () => {
    const { result } = setupInteraction(7);
    act(() => {
      result.current.centerOn({ q: 2, r: -1 }, { animate: false });
    });
    // We can't assert the exact pan without the full hex→world
    // conversion here, but we assert it moved AND that a subsequent
    // centerOn(origin) returns to near-zero pan.
    const movedPan = { ...result.current.pan };
    expect(movedPan.x !== 0 || movedPan.y !== 0).toBe(true);
    act(() => {
      result.current.centerOn({ q: 0, r: 0 }, { animate: false });
    });
    expect(Math.abs(result.current.pan.x)).toBeLessThan(1);
    expect(Math.abs(result.current.pan.y)).toBeLessThan(1);
  });

  it('bumps zoom to FOCUS_BUMP_ZOOM (0.8) when current zoom < 0.6', () => {
    const { result } = setupInteraction(7);
    act(() => {
      result.current.zoomTo(0.5);
    });
    act(() => {
      result.current.centerOn(
        { q: 0, r: 0 },
        { animate: false, bumpLowZoom: true },
      );
    });
    expect(result.current.zoom).toBeCloseTo(0.8, 5);
  });

  it('snaps camera focus when reduced motion is requested', () => {
    const matchMediaMock = window.matchMedia as jest.MockedFunction<
      typeof window.matchMedia
    >;
    const previousMatchMedia = matchMediaMock.getMockImplementation();
    matchMediaMock.mockImplementation((query: string) => {
      return {
        matches: query === '(prefers-reduced-motion: reduce)',
        media: query,
        onchange: null,
        addEventListener: jest.fn(),
        removeEventListener: jest.fn(),
        addListener: jest.fn(),
        removeListener: jest.fn(),
        dispatchEvent: jest.fn(),
      } as MediaQueryList;
    });
    const interaction = {
      panBy: jest.fn(),
      zoomBy: jest.fn(),
      centerOn: jest.fn(),
    };

    let unmount: (() => void) | undefined;

    try {
      const hook = renderHook(() => useCameraControls(interaction));
      unmount = hook.unmount;

      act(() => {
        hook.result.current.centerOn({ q: 1, r: -1 });
      });

      expect(interaction.centerOn).toHaveBeenCalledWith(
        { q: 1, r: -1 },
        { animate: false },
      );
    } finally {
      unmount?.();
      if (previousMatchMedia) {
        matchMediaMock.mockImplementation(previousMatchMedia);
      }
    }
  });
});

// =============================================================================
// 10.3 — panBy clamps to bounds
// =============================================================================

describe('panBy clamping (task 10.3)', () => {
  it('cannot pan beyond the map bounds', () => {
    const { result } = setupInteraction(7);
    // Blast the pan to +∞ — expect it clamped.
    act(() => {
      result.current.panBy(1_000_000, 1_000_000);
    });
    const vb = result.current.viewBox;
    const halfW = (vb.width * result.current.zoom) / 2;
    const halfH = (vb.height * result.current.zoom) / 2;
    expect(result.current.pan.x).toBeLessThanOrEqual(halfW + 0.001);
    expect(result.current.pan.y).toBeLessThanOrEqual(halfH + 0.001);
    expect(result.current.pan.x).toBeGreaterThan(0);
    expect(result.current.pan.y).toBeGreaterThan(0);
  });
});

// =============================================================================
// 10.4 — WASD panBy one hex-width per keystroke
// =============================================================================

describe('useCameraControls panByHex (task 10.4)', () => {
  it('each direction pans by exactly HEX_WIDTH pixels', () => {
    const { result } = setupInteraction(7);
    // Wrap in a second hook render to expose useCameraControls over
    // the interaction state.
    const cam = renderHook(() => useCameraControls(result.current));
    act(() => {
      cam.result.current.panByHex('left');
    });
    expect(result.current.pan.x).toBeCloseTo(HEX_WIDTH, 5);
    act(() => {
      cam.result.current.panByHex('right');
    });
    expect(result.current.pan.x).toBeCloseTo(0, 5);
    act(() => {
      cam.result.current.panByHex('up');
    });
    expect(result.current.pan.y).toBeCloseTo(HEX_WIDTH, 5);
    act(() => {
      cam.result.current.panByHex('down');
    });
    expect(result.current.pan.y).toBeCloseTo(0, 5);
  });
});

// =============================================================================
// 10.5 — double-click unit flow (unit-test proxy)
// =============================================================================

describe('token double-click focus (task 10.5)', () => {
  it('UnitTokenForType calls onDoubleClick with unit id', () => {
    // We avoid rendering the full HexMapDisplay (complex dependency
    // graph). Instead we assert the prop flow that GameplayLayout
    // relies on: UnitTokenForType's double-click fires with the
    // unit id, so the GameplayLayout handler (which calls
    // centerOn + onUnitSelect) gets everything it needs.
    const { UnitTokenForType } = jest.requireActual(
      '@/components/gameplay/UnitToken/UnitTokenForType',
    );
    const onDouble = jest.fn();
    render(
      <svg>
        <UnitTokenForType
          token={tokenAt(1, 2)}
          onDoubleClick={onDouble}
          onClick={() => {}}
        />
      </svg>,
    );
    const group = document.querySelector('[data-testid="unit-token-u-1-2"]');
    expect(group).not.toBeNull();
    fireEvent.doubleClick(group as Element);
    expect(onDouble).toHaveBeenCalledWith('u-1-2');
  });
});

// =============================================================================
// 10.6 — minimap click pans
// =============================================================================

describe('Minimap click routes to onCenterAt (task 10.6)', () => {
  it('fires onCenterAt with a world-space point when the SVG is clicked outside the viewport rect', () => {
    const onCenterAt = jest.fn();
    const onDragPan = jest.fn();
    const { container } = render(
      <Minimap
        radius={7}
        tokens={[tokenAt(0, 0), tokenAt(3, -1)]}
        // Zoomed-in so the viewport rect is smaller than the minimap
        // and a corner click lands outside the drag hit-area.
        camera={{ zoom: 2, pan: { x: 0, y: 0 } }}
        onCenterAt={onCenterAt}
        onDragPan={onDragPan}
      />,
    );
    const svg = container.querySelector('[data-testid="minimap-svg"]');
    expect(svg).not.toBeNull();
    // Patch bounding rect so eventToWorld doesn't early-return.
    const rect = {
      left: 0,
      top: 0,
      right: MINIMAP_SIZE,
      bottom: MINIMAP_SIZE,
      width: MINIMAP_SIZE,
      height: MINIMAP_SIZE,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    };
    (svg as SVGSVGElement).getBoundingClientRect = () => rect as DOMRect;
    // Click in a corner far from the viewport-rect center.
    // jsdom has no PointerEvent; a MouseEvent carries the fields the map reads.
    fireEvent(
      svg as Element,
      new MouseEvent('pointerdown', {
        bubbles: true,
        clientX: 5,
        clientY: 5,
      }),
    );
    expect(onCenterAt).toHaveBeenCalled();
    const call = onCenterAt.mock.calls[0][0];
    expect(typeof call.x).toBe('number');
    expect(typeof call.y).toBe('number');
  });
});

// =============================================================================
// 10.7 — help overlay toggle
// =============================================================================

describe('HotkeyHelpOverlay (task 10.7)', () => {
  it('renders nothing when closed', () => {
    const { container } = render(
      <HotkeyHelpOverlay open={false} onClose={() => {}} />,
    );
    expect(
      container.querySelector('[data-testid="hotkey-help-overlay"]'),
    ).toBeNull();
  });

  it('renders when open and dismisses on close-button click', () => {
    const onClose = jest.fn();
    render(<HotkeyHelpOverlay open={true} onClose={onClose} />);
    expect(screen.getByTestId('hotkey-help-overlay')).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText(/close shortcuts help/i));
    expect(onClose).toHaveBeenCalled();
  });
});

// =============================================================================
// Extra — minimap geometry sanity (supports tasks 5.1, 5.3)
// =============================================================================

describe('minimapGeometry', () => {
  const MINIMAP_FRAME = { width: MINIMAP_SIZE, height: MINIMAP_SIZE };

  it('round-trips world → pixel → world', () => {
    const bounds = worldBoundsForRadius(7);
    const world = { x: 50, y: -30 };
    const pixel = worldToMinimapPixel(world, bounds, MINIMAP_FRAME);
    const back = minimapPixelToWorld(pixel, bounds, MINIMAP_FRAME);
    expect(back.x).toBeCloseTo(world.x, 5);
    expect(back.y).toBeCloseTo(world.y, 5);
  });

  it('viewport rect shrinks as zoom increases', () => {
    const bounds = worldBoundsForRadius(7);
    const zoomed = viewportRectOnMinimap(
      { viewBox: bounds, zoom: 2, pan: { x: 0, y: 0 } },
      bounds,
      MINIMAP_FRAME,
    );
    const wide = viewportRectOnMinimap(
      { viewBox: bounds, zoom: 1, pan: { x: 0, y: 0 } },
      bounds,
      MINIMAP_FRAME,
    );
    expect(zoomed.width).toBeLessThan(wide.width);
  });
});

describe('HotkeyHintBadge', () => {
  beforeEach(() => {
    // Ensure the "seen" flag is cleared so the badge mounts.
    window.localStorage.removeItem(HINT_STORAGE_KEY);
  });

  it('mounts when the user has not seen the hint yet', () => {
    render(<HotkeyHintBadge />);
    expect(screen.queryByRole('status')).toBeInTheDocument();
  });
});
