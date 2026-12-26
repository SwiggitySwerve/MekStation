import { act, fireEvent, render, screen } from '@testing-library/react';

import type { IUnitToken } from '@/types/gameplay';

import { viewerKnownTokenHexes } from '@/components/gameplay/fogVisibility';
import {
  HINT_STORAGE_KEY,
  HotkeyHintBadge,
} from '@/components/gameplay/help/HotkeyHelpOverlay';
import { HEX_WIDTH, hexToPixel } from '@/constants/hexMap';
import {
  Facing,
  GameSide,
  MovementType,
  TokenUnitType,
} from '@/types/gameplay';
import { hexDistance, hexesInRange } from '@/utils/gameplay/hexMath';

import type { MapInteractionState } from '../useMapInteraction';

import {
  BattleSurface,
  type IBattleSurface,
} from '../../compactBattle/BattleSurface';
import { HexMapDisplay } from '../HexMapDisplay';
import { projectMapPoint } from '../projection';
import {
  buildMapViewBox,
  cameraViewBox,
  fitCameraToHexes,
  formatViewBox,
} from '../useMapInteraction.camera';
import { parseLayerTransform } from './mapViewport.test-helpers';

const RADIUS = 5;
/** The phone-sized map zooms in on its units only on a board this wide. */
const PHONE_RADIUS = 7;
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
    position: { q: 4, r: -4 },
    lastKnownPosition: { q: 2, r: -1 },
  }),
  token({
    unitId: 'enemy-hidden',
    side: GameSide.Opponent,
    fogStatus: 'hidden',
    position: { q: -5, r: 5 },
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

function renderMap(
  tokens: readonly IUnitToken[],
  frameKey?: string,
  edgeControls = false,
) {
  let interaction: MapInteractionState | null = null;
  const onReady = (next: MapInteractionState) => {
    interaction = next;
  };
  const ui = (nextTokens: readonly IUnitToken[], key?: string) => (
    <HexMapDisplay
      mapId="fit-to-units-map"
      defaultFrameKey={key}
      edgeControls={edgeControls}
      radius={RADIUS}
      tokens={nextTokens as IUnitToken[]}
      selectedHex={null}
      onInteractionReady={onReady}
    />
  );
  const view = render(ui(tokens, frameKey));
  return {
    rerender: (next: readonly IUnitToken[], key?: string) =>
      view.rerender(ui(next, key)),
    interaction: () => {
      if (!interaction) throw new Error('no interaction');
      return interaction;
    },
  };
}

const sizerViewBox = () => {
  const box = screen.getByTestId('map-viewport-sizer').getAttribute('viewBox');
  if (!box) throw new Error('Map viewport has no viewBox');
  return box;
};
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
    // A moved camera turns about the hex at its centre, at the same zoom.
    act(() => interaction().rotateIsometricRight());
    const turned = sizerViewBox().split(' ').map(Number);
    const before = panned.split(' ').map(Number);
    expect(turned.slice(2)).toEqual(before.slice(2));
    expect(turned.slice(0, 2)).not.toEqual(before.slice(0, 2));
    act(() => interaction().rotateIsometricLeft());
    sizerViewBox()
      .split(' ')
      .map(Number)
      .forEach((value, i) => expect(value).toBeCloseTo(before[i], 6));
    act(() => interaction().rotateIsometricRight());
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

  it('fits the hosted mover’s reachable edge on activation and leaves manual zoom alone', () => {
    sizerBox = { width: 390, height: 844 };
    const tokens = [
      token({ unitId: 'atlas', position: { q: -2, r: 5 }, isSelected: true }),
      token({ unitId: 'locust', position: { q: -1, r: 5 } }),
      token({
        unitId: 'enemy',
        position: { q: 2, r: -5 },
        side: GameSide.Opponent,
      }),
      token({
        unitId: 'other',
        position: { q: 3, r: -5 },
        side: GameSide.Opponent,
      }),
    ];
    let camera: MapInteractionState | undefined;
    const board = (actor: string | null) => (
      <BattleSurface.Provider
        value={
          {
            serverMode: 'hosted',
            movementActor: actor,
            focusedId: null,
            canFocus: () => true,
          } as unknown as IBattleSurface
        }
      >
        <HexMapDisplay
          radius={RADIUS}
          tokens={tokens}
          projectionMode="tabletop"
          selectedHex={null}
          movementRange={
            actor
              ? [-5, 5].map((q) => ({
                  hex: { q, r: 0 },
                  mpCost: 10,
                  movementType: MovementType.Run,
                  reachable: true,
                }))
              : []
          }
          onInteractionReady={(next) => {
            camera = next;
          }}
        />
      </BattleSurface.Provider>
    );
    const { rerender } = render(board(null));
    const before = sizerViewBox();
    rerender(board('atlas'));
    expect(sizerViewBox()).not.toEqual(before);
    const [x, , width] = sizerViewBox().split(' ').map(Number);
    // Keep at least a 44px hex when the full movement envelope allows it.
    expect((HEX_WIDTH * sizerBox.width) / width).toBeGreaterThanOrEqual(44);
    for (const q of [-5, 5]) {
      const centre = ((hexToPixel(q, 0).x - x) * sizerBox.width) / width;
      expect(centre).toBeGreaterThan(15);
      expect(centre).toBeLessThan(sizerBox.width - 15);
    }
    act(() => camera!.zoomTo(1.8));
    const chosen = sizerViewBox();
    rerender(board('locust'));
    expect(sizerViewBox()).toBe(chosen);
  });

  it('fits once when units first arrive after mount, then never re-fits on moves', () => {
    const { rerender, interaction } = renderMap([]);
    expect(sizerViewBox()).toBe(WHOLE_BOARD);

    rerender(TOKENS);
    const fitted = expectedFitViewBox(TOKENS);
    expect(sizerViewBox()).toBe(fitted);

    const moved = TOKENS.map((t) =>
      t.unitId === 'own-a' ? { ...t, position: { q: -4, r: 3 } } : t,
    );
    rerender(moved);
    expect(sizerViewBox()).toBe(fitted);
    expect(interaction().zoom).toBeGreaterThan(1);
  });

  it.each(['pan', 'zoom'])(
    'refits on a new order until a manual %s, then respects Reset',
    (action) => {
      const { rerender, interaction } = renderMap(TOKENS, 'move-a');
      const moved = [token({ unitId: 'own-a', position: { q: -4, r: 3 } })];
      rerender(moved, 'move-a');
      expect(sizerViewBox()).toBe(expectedFitViewBox(TOKENS));
      rerender(moved, 'move-b');
      expect(sizerViewBox()).toBe(expectedFitViewBox(moved));
      act(() => {
        if (action === 'pan') interaction().panBy(110, 50);
        else interaction().zoomTo(0.7);
      });
      const manual = sizerViewBox();
      expect(manual).not.toBe(expectedFitViewBox(moved));
      rerender(TOKENS, 'shoot-a');
      expect(sizerViewBox()).toBe(manual);
      act(() => interaction().resetView());
      expect(sizerViewBox()).toBe(expectedFitViewBox(TOKENS));
      rerender(moved, 'shoot-b');
      expect(sizerViewBox()).toBe(expectedFitViewBox(moved));
    },
  );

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
    let controlsResized: (() => void) | undefined;
    beforeEach(() => {
      resize = null;
      controlsResized = undefined;
      global.ResizeObserver = class {
        constructor(private readonly cb: ResizeObserverCallback) {}
        observe(element: Element): void {
          if (element.hasAttribute('data-map-fit-inset')) {
            controlsResized = () =>
              this.cb([], this as unknown as ResizeObserver);
          }
          if (element.getAttribute('data-testid') !== 'map-viewport-sizer')
            return;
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

    it('remeasures the live Match Details dock when a desktop battle narrows to a phone, until a manual pan', () => {
      const tokens = [
        token({ unitId: 'atlas', position: { q: -2, r: 5 } }),
        token({ unitId: 'locust', position: { q: -1, r: 5 } }),
        token({
          unitId: 'enemy',
          side: GameSide.Opponent,
          position: { q: 2, r: -5 },
        }),
        token({
          unitId: 'other',
          side: GameSide.Opponent,
          position: { q: 3, r: -5 },
        }),
      ];
      const destinations = hexesInRange({ q: 0, r: 0 }, RADIUS).filter(
        (h) =>
          hexDistance(h, tokens[0].position) <= 3 &&
          !tokens.some((t) => hexDistance(h, t.position) === 0),
      );
      const controls = () => [
        [8, 8, 44, 182],
        [sizerBox.width - 52, 8, 44, 182],
        [sizerBox.width / 2 - 100, 8, 200, 44],
        [8, sizerBox.height - 146, 88, 44],
        [sizerBox.width - 52, sizerBox.height - 98, 44, 44],
        [8, sizerBox.height - 94, 140, 44],
        [sizerBox.width / 2 - 46, sizerBox.height - 52, 92, 44],
        [sizerBox.width - 106, sizerBox.height - 52, 98, 44],
      ];
      const getRect = HTMLElement.prototype.getBoundingClientRect;
      jest
        .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
        .mockImplementation(function (this: HTMLElement) {
          const index = this.dataset.obstacle;
          if (!index) return getRect.call(this);
          const [left, top, width, height] = controls()[Number(index)];
          return { left, top, width, height } as DOMRect;
        });
      let camera: MapInteractionState;
      const board = (panel: IBattleSurface['panel'], moving = false) => (
        <BattleSurface.Provider
          value={
            {
              serverMode: 'hosted',
              panel,
              movementActor: moving ? 'atlas' : null,
              focusedId: null,
              canFocus: () => true,
            } as unknown as IBattleSurface
          }
        >
          <HexMapDisplay
            radius={RADIUS}
            tokens={tokens}
            projectionMode="tabletop"
            selectedHex={null}
            movementRange={
              moving
                ? destinations.map((hex) => ({
                    hex,
                    mpCost: 5,
                    movementType: MovementType.Run,
                    reachable: true,
                  }))
                : []
            }
            overlayChildren={controls().map((_, i) => (
              <div key={i} data-map-fit-inset data-obstacle={i} />
            ))}
            onInteractionReady={(next) => {
              camera = next;
            }}
          />
        </BattleSurface.Provider>
      );
      sizerBox = { width: 1440, height: 900 };
      const { rerender } = render(board(null));
      rerender(board('menu'));
      rerender(board('details'));
      for (const height of [346, 392, 493, 352]) {
        const moving = height === 352;
        if (moving) rerender(board('details', true));
        sizerBox = { width: 390, height };
        act(() => resize?.(sizerBox));
        const [vx, vy, vw, vh] = sizerViewBox().split(' ').map(Number);
        const scale = Math.min(sizerBox.width / vw, height / vh);
        for (const position of [
          ...tokens.map((t) => t.position),
          ...(moving ? destinations : []),
        ]) {
          const p = projectMapPoint(
            hexToPixel(position.q, position.r),
            'tabletop',
            camera!.isometricRotationStep,
          );
          const x = (p.x - vx - vw / 2) * scale + sizerBox.width / 2;
          const y = (p.y - vy - vh / 2) * scale + height / 2;
          for (const [left, top, w, h] of controls()) {
            expect(
              Math.max(left - x, top - y, x - left - w, y - top - h),
            ).toBeGreaterThan((HEX_WIDTH * scale) / 2);
          }
        }
      }
      act(() => camera!.panBy(48, 20));
      const chosen = sizerViewBox();
      sizerBox = { width: 390, height: 844 };
      rerender(board(null));
      act(() => resize?.(sizerBox));
      expect(sizerViewBox()).toEqual(chosen);
    });

    it('publishes control bounds only once a fit has both a viewport and a unit', () => {
      sizerBox = { width: 0, height: 0 };
      const { interaction, rerender } = renderMap(TOKENS, 'opening', true);
      expect(interaction().controlInsets).toBeUndefined();
      rerender([], 'waiting');
      sizerBox = { ...VIEWPORT };
      act(() => resize?.(VIEWPORT));
      expect(interaction().controlInsets).toBeUndefined();
      expect(sizerViewBox()).toBe(WHOLE_BOARD);
      rerender(TOKENS, 'moving');
      const insets = interaction().controlInsets;
      expect(insets?.length).toBeGreaterThan(0);
      expect(sizerViewBox()).not.toBe(WHOLE_BOARD);
      rerender([...TOKENS], 'moving');
      expect(interaction().controlInsets).toBe(insets);
    });

    it('updates control bounds after a manual pan without moving the camera on resize', () => {
      let width = 54;
      const getRect = HTMLElement.prototype.getBoundingClientRect;
      jest
        .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
        .mockImplementation(function (this: HTMLElement) {
          if (this.getAttribute('data-testid') !== 'zoom-controls')
            return getRect.call(this);
          return {
            left: sizerBox.width - width,
            top: 12,
            width,
            height: 44,
          } as DOMRect;
        });
      const { interaction, rerender } = renderMap(TOKENS, 'move', true);
      const strip = () => interaction().controlInsets?.find((i) => i.y === 12);
      expect(strip()?.x).toBe(VIEWPORT.width - width);
      act(() => interaction().panBy(90, 45));
      const manual = sizerViewBox();
      sizerBox = { width: 375, height: 560 };
      act(() => resize?.(sizerBox));
      expect(sizerViewBox()).toBe(manual);
      expect(strip()?.x).toBe(375 - width);
      width = 88;
      act(() => controlsResized?.());
      expect(strip()).toEqual({ x: 375 - width, y: 12, width, height: 44 });
      const stable = interaction().controlInsets;
      act(() => controlsResized?.());
      expect(interaction().controlInsets).toBe(stable);
      expect(sizerViewBox()).toBe(manual);
      rerender([], 'idle');
      expect(interaction().controlInsets).toBeUndefined();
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

    it('keeps one fit when entering battle before the resize observer catches up', () => {
      const { interaction, rerender } = renderMap(TOKENS, 'desk');
      sizerBox = { ...PHONE };
      rerender([...TOKENS], 'battle');
      expect(sizerViewBox()).toBe(expectedFitViewBox(TOKENS, PHONE));
      const fitted = interaction().pan;
      // Publishing new controls lets the parent project fresh token objects
      // in this same pre-paint pass, before ResizeObserver has delivered.
      rerender([...TOKENS], 'battle');
      expect(interaction().pan).toBe(fitted);
      act(() => resize?.(PHONE));
      expect(interaction().pan).toBe(fitted);
    });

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
          t.unitId === 'own-a' ? { ...t, position: { q: -4, r: 3 } } : t,
        ),
      );
      expect(sizerViewBox()).toBe(phoneFit);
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
        radius={PHONE_RADIUS}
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
    const board = buildMapViewBox(PHONE_RADIUS);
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
