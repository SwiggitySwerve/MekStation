import { act, fireEvent, render, screen } from '@testing-library/react';

import type { IUnitToken } from '@/types/gameplay';

import { viewerKnownTokenHexes } from '@/components/gameplay/fogVisibility';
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

function expectedFitViewBox(tokens: readonly IUnitToken[]): string {
  const viewBox = buildMapViewBox(RADIUS);
  const camera = fitCameraToHexes({
    hexes: viewerKnownTokenHexes(tokens),
    layers: { projectionMode: 'topDown', isometricRotationStep: 0 },
    viewBox,
    viewport: VIEWPORT,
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
  });

  it('keeps the whole-board view in a phone-sized map when the fit gains under 1.2x', () => {
    // The 375 px layout's map panel; units up and down the board fit at
    // about 1.15x, which only pushes them under the overlays.
    sizerBox = { width: 375, height: 225 };
    const column = [
      token({ unitId: 'north', position: { q: 0, r: -5 } }),
      token({
        unitId: 'south',
        side: GameSide.Opponent,
        position: { q: 0, r: 5 },
      }),
    ];
    const { interaction } = renderMap(column);
    expect(sizerViewBox()).toBe(WHOLE_BOARD);
    expect(interaction().zoom).toBe(1);

    act(() => interaction().panBy(60, 40));
    fireEvent.click(screen.getByTestId('reset-view-btn'));
    expect(sizerViewBox()).toBe(WHOLE_BOARD);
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
