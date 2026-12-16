import { act, fireEvent, render, screen } from '@testing-library/react';

import type { IUnitToken } from '@/types/gameplay';

import { viewerKnownTokenHexes } from '@/components/gameplay/fogVisibility';
import {
  HINT_STORAGE_KEY,
  HotkeyHintBadge,
} from '@/components/gameplay/help/HotkeyHelpOverlay';
import { hexToPixel } from '@/constants/hexMap';
import { Facing, GameSide, TokenUnitType } from '@/types/gameplay';

import type { MapInteractionState } from '../useMapInteraction';

import { HexMapDisplay } from '../HexMapDisplay';
import {
  buildMapViewBox,
  cameraViewBox,
  fitCameraToHexes,
  formatViewBox,
} from '../useMapInteraction.camera';
import { parseLayerTransform } from './mapViewport.test-helpers';

const RADIUS = 7;
const VIEWPORT = { width: 900, height: 600 };

function token(overrides: Partial<IUnitToken>): IUnitToken {
  return {
    unitId: 'u',
    name: 'Unit',
    side: GameSide.Player,
    position: { q: 0, r: 0 },
    facing: Facing.North,
    isSelected: false,
    isValidTarget: false,
    isDestroyed: false,
    designation: 'U',
    unitType: TokenUnitType.Mech,
    ...overrides,
  } as IUnitToken;
}

const TOKENS: readonly IUnitToken[] = [
  token({ unitId: 'own-a', position: { q: -2, r: 1 } }),
  token({ unitId: 'own-b', position: { q: 1, r: 0 } }),
  token({
    unitId: 'enemy-ghost',
    side: GameSide.Opponent,
    fogStatus: 'lastKnown',
    position: { q: 6, r: -6 },
    lastKnownPosition: { q: 2, r: -1 },
  }),
  token({
    unitId: 'enemy-hidden',
    side: GameSide.Opponent,
    fogStatus: 'hidden',
    position: { q: -7, r: 7 },
  }),
];

// A browser lays the sizer svg out before the first paint; jsdom does not,
// so give it a box from the start (the mount-time fit reads it). The rect
// carries the camera layer's preview transform, as a browser's would.
let sizerBox = { ...VIEWPORT };
beforeEach(() => {
  sizerBox = { ...VIEWPORT };
  const real = SVGElement.prototype.getBoundingClientRect;
  jest
    .spyOn(SVGElement.prototype, 'getBoundingClientRect')
    .mockImplementation(function (this: SVGElement) {
      if (this.getAttribute('data-testid') !== 'map-viewport-sizer') {
        return real.call(this);
      }
      const layer = this.parentElement as HTMLElement;
      const { x, y, scale } = parseLayerTransform(layer.style.transform);
      const width = sizerBox.width * scale;
      const height = sizerBox.height * scale;
      return {
        left: x,
        top: y,
        x,
        y,
        width,
        height,
        right: x + width,
        bottom: y + height,
        toJSON: () => ({}),
      } as DOMRect;
    });
});

afterEach(() => jest.restoreAllMocks());

function expectedFitViewBox(
  tokens: readonly IUnitToken[],
  viewport: { width: number; height: number } = VIEWPORT,
): string {
  const viewBox = buildMapViewBox(RADIUS);
  const camera = fitCameraToHexes({
    hexes: viewerKnownTokenHexes(tokens),
    layers: { projectionMode: 'topDown', isometricRotationStep: 0 },
    viewBox,
    viewport,
  });
  if (!camera) throw new Error('expected a fit');
  return formatViewBox(cameraViewBox({ ...camera, viewBox }));
}

const WHOLE_BOARD = formatViewBox(buildMapViewBox(RADIUS));

function renderMap(tokens: readonly IUnitToken[]) {
  let interaction: MapInteractionState | null = null;
  const onReady = (next: MapInteractionState) => {
    interaction = next;
  };
  const ui = (nextTokens: readonly IUnitToken[]) => (
    <HexMapDisplay
      mapId="fit-to-units-map"
      radius={RADIUS}
      tokens={nextTokens as IUnitToken[]}
      selectedHex={null}
      onInteractionReady={onReady}
    />
  );
  const view = render(ui(tokens));
  return {
    rerender: (next: readonly IUnitToken[]) => view.rerender(ui(next)),
    interaction: () => {
      if (!interaction) throw new Error('no interaction');
      return interaction;
    },
  };
}

const sizerViewBox = () =>
  screen.getByTestId('map-viewport-sizer').getAttribute('viewBox');
const layerTransform = () =>
  screen.getByTestId('map-camera-layer').style.transform;

describe('HexMapDisplay fit-to-units default camera', () => {
  it('keeps an automatically framed unit centred through view changes, until the player pans', () => {
    const { interaction } = renderMap([token({ position: { q: -2, r: 2 } })]);
    const flat = sizerViewBox();
    act(() => interaction().setProjectionMode('tabletop'));
    const tilted = sizerViewBox();
    expect(tilted).not.toBe(flat);
    act(() => interaction().rotateIsometricLeft());
    expect(sizerViewBox()).not.toBe(tilted);
    act(() => interaction().panBy(24, 30));
    const panned = sizerViewBox();
    act(() => interaction().rotateIsometricRight());
    expect(sizerViewBox()).toBe(panned);
    act(() => interaction().resetView());
    expect(sizerViewBox()).toBe(tilted);
    act(() => interaction().setProjectionMode('topDown'));
    expect(sizerViewBox()).toBe(flat);
  });

  it('opens fitted to the fog-safe units, with no preview transform left over', () => {
    renderMap(TOKENS);
    expect(sizerViewBox()).toBe(expectedFitViewBox(TOKENS));
    expect(sizerViewBox()).not.toBe(WHOLE_BOARD);
    expect(layerTransform()).toBe('');
  });

  it('Reset View returns to the fit after a pan and a zoom', () => {
    const { interaction } = renderMap(TOKENS);
    const fitted = sizerViewBox();

    act(() => interaction().panBy(120, -80));
    act(() => interaction().zoomTo(0.6));
    expect(sizerViewBox()).not.toBe(fitted);

    fireEvent.click(screen.getByTestId('reset-view-btn'));
    expect(sizerViewBox()).toBe(fitted);
    expect(layerTransform()).toBe('');
  });

  it('fits once when units first arrive after mount, then never re-fits on moves', () => {
    const { rerender, interaction } = renderMap([]);
    expect(sizerViewBox()).toBe(WHOLE_BOARD);

    rerender(TOKENS);
    const fitted = expectedFitViewBox(TOKENS);
    expect(sizerViewBox()).toBe(fitted);

    const moved = TOKENS.map((t) =>
      t.unitId === 'own-a' ? { ...t, position: { q: -5, r: 4 } } : t,
    );
    rerender(moved);
    expect(sizerViewBox()).toBe(fitted);
    expect(interaction().zoom).toBeGreaterThan(1);
  });

  it('leaves a camera the user moved before units arrived where they put it', () => {
    const { rerender, interaction } = renderMap([]);
    act(() => interaction().panBy(120, -80));
    const panned = sizerViewBox();
    expect(panned).not.toBe(WHOLE_BOARD);

    rerender(TOKENS);
    expect(sizerViewBox()).toBe(panned);
    expect(sizerViewBox()).not.toBe(expectedFitViewBox(TOKENS));
  });

  describe('a viewport that is laid out after mount', () => {
    const RealResizeObserver = global.ResizeObserver;
    let resize: ((box: { width: number; height: number }) => void) | null;
    beforeEach(() => {
      resize = null;
      global.ResizeObserver = class {
        constructor(private readonly cb: ResizeObserverCallback) {}
        observe(): void {
          resize = (box) =>
            this.cb(
              [{ contentRect: box } as ResizeObserverEntry],
              this as unknown as ResizeObserver,
            );
        }
        unobserve(): void {}
        disconnect(): void {}
      } as unknown as typeof ResizeObserver;
    });
    afterEach(() => {
      global.ResizeObserver = RealResizeObserver;
    });

    it('fits once the 0x0 sizer grows to a real size', () => {
      sizerBox = { width: 0, height: 0 };
      renderMap(TOKENS);
      expect(sizerViewBox()).toBe(WHOLE_BOARD);

      sizerBox = { ...VIEWPORT };
      act(() => resize?.(VIEWPORT));
      expect(sizerViewBox()).toBe(expectedFitViewBox(TOKENS));
      expect(layerTransform()).toBe('');
    });

    // Nightly 48676409396: the sweep fitted at 1280x720, resized to a
    // phone and kept the desktop framing, with the units under the overlays.
    const PHONE = { width: 375, height: 224 };

    it('re-fits when the viewport is resized while the camera is still the fit', () => {
      const { rerender } = renderMap(TOKENS);
      expect(sizerViewBox()).toBe(expectedFitViewBox(TOKENS));
      const phoneFit = expectedFitViewBox(TOKENS, PHONE);
      expect(phoneFit).not.toBe(expectedFitViewBox(TOKENS));

      sizerBox = { ...PHONE };
      act(() => resize?.(PHONE));
      expect(sizerViewBox()).toBe(phoneFit);
      expect(layerTransform()).toBe('');

      // Unit moves still never re-fit.
      rerender(
        TOKENS.map((t) =>
          t.unitId === 'own-a' ? { ...t, position: { q: -5, r: 4 } } : t,
        ),
      );
      expect(sizerViewBox()).toBe(phoneFit);
    });

    it('keeps a camera the user moved when the viewport is resized', () => {
      const { interaction } = renderMap(TOKENS);
      act(() => interaction().panBy(120, -80));
      const panned = sizerViewBox();

      sizerBox = { ...PHONE };
      act(() => resize?.(PHONE));
      expect(sizerViewBox()).toBe(panned);
    });

    it('follows the viewport again after Reset View', () => {
      const { interaction } = renderMap(TOKENS);
      act(() => interaction().panBy(120, -80));
      fireEvent.click(screen.getByTestId('reset-view-btn'));
      expect(sizerViewBox()).toBe(expectedFitViewBox(TOKENS));

      sizerBox = { ...PHONE };
      act(() => resize?.(PHONE));
      expect(sizerViewBox()).toBe(expectedFitViewBox(TOKENS, PHONE));
    });
  });

  it('frames the units clear of the shortcut hint and the control row in a phone-sized map', () => {
    // The 375 px layout's map panel: the hint sits top-left, the control
    // row spans the bottom. Rects are relative to the sizer at (0, 0); the
    // hint is the badge's measured size at 375.
    sizerBox = { width: 375, height: 224 };
    const hintRect = { x: 8, y: 8, width: 193.8, height: 46 };
    const rowRect = { x: 8, y: 164, width: 359, height: 52 };
    const realHtml = HTMLElement.prototype.getBoundingClientRect;
    jest
      .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
      .mockImplementation(function (this: HTMLElement) {
        const id = this.getAttribute('data-testid');
        const r =
          id === 'hotkey-hint-badge'
            ? hintRect
            : id === 'zoom-controls'
              ? rowRect
              : null;
        if (!r) return realHtml.call(this);
        return {
          left: r.x,
          top: r.y,
          x: r.x,
          y: r.y,
          width: r.width,
          height: r.height,
          right: r.x + r.width,
          bottom: r.y + r.height,
          toJSON: () => ({}),
        } as DOMRect;
      });
    window.localStorage.removeItem(HINT_STORAGE_KEY);
    // Framed clear of the row alone, the north-west unit lands under the
    // hint, so this pins the hint inset (asserted below).
    const column = [
      token({ unitId: 'north-west', position: { q: -1, r: -1 } }),
      token({ unitId: 'south-east', position: { q: 1, r: 1 } }),
    ];
    let interaction: MapInteractionState | null = null;
    render(
      <HexMapDisplay
        mapId="fit-insets-map"
        radius={RADIUS}
        tokens={column}
        selectedHex={null}
        onInteractionReady={(next) => {
          interaction = next;
        }}
        overlayChildren={<HotkeyHintBadge />}
      />,
    );
    expect(screen.queryByTestId('hotkey-hint-badge')).not.toBeNull();
    expect(interaction!.zoom).toBeGreaterThan(1);

    const inside = (p: { x: number; y: number }, r: typeof hintRect) =>
      p.x >= r.x && p.x <= r.x + r.width && p.y >= r.y && p.y <= r.y + r.height;
    const screenCentre = (viewBox: string, t: IUnitToken) => {
      const [vx, vy, vw, vh] = viewBox.split(' ').map(Number);
      const s = Math.min(sizerBox.width / vw, sizerBox.height / vh);
      const world = hexToPixel(t.position.q, t.position.r);
      return {
        x: (world.x - vx) * s + (sizerBox.width - vw * s) / 2,
        y: (world.y - vy) * s + (sizerBox.height - vh * s) / 2,
      };
    };
    for (const t of column) {
      const centre = screenCentre(sizerViewBox()!, t);
      expect(inside(centre, { x: 0, y: 0, width: 375, height: 224 })).toBe(
        true,
      );
      expect(inside(centre, hintRect)).toBe(false);
      expect(inside(centre, rowRect)).toBe(false);
    }
    // Without the hint inset the north-west unit would sit under the hint.
    const board = buildMapViewBox(RADIUS);
    const rowOnly = fitCameraToHexes({
      hexes: column.map((t) => t.position),
      layers: { projectionMode: 'topDown', isometricRotationStep: 0 },
      viewBox: board,
      viewport: sizerBox,
      insets: [rowRect],
    })!;
    expect(
      inside(
        screenCentre(
          formatViewBox(cameraViewBox({ ...rowOnly, viewBox: board })),
          column[0],
        ),
        hintRect,
      ),
    ).toBe(true);

    // Reset View measures the same overlays and lands on the same frame.
    const fitted = sizerViewBox();
    act(() => interaction!.panBy(40, -30));
    fireEvent.click(screen.getByTestId('reset-view-btn'));
    expect(sizerViewBox()).toBe(fitted);
  });

  it('keeps the whole-board view, and Reset View to it, when there are no units', () => {
    const { interaction } = renderMap([]);
    expect(sizerViewBox()).toBe(WHOLE_BOARD);

    act(() => interaction().panBy(60, 40));
    fireEvent.click(screen.getByTestId('reset-view-btn'));
    expect(sizerViewBox()).toBe(WHOLE_BOARD);
    expect(interaction().zoom).toBe(1);
    expect(interaction().pan).toEqual({ x: 0, y: 0 });
  });
});
