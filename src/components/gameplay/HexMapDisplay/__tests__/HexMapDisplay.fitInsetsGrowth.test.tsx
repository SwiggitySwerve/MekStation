/**
 * The order controls (`data-map-fit-inset`) can grow after the default
 * camera has been fitted, with no viewport resize, projection change,
 * rotation or new frame key. The automatic fit must re-frame the units
 * clear of the larger controls; a camera the player moved stays theirs.
 * On a full desktop battle, which uses the round battle controls, opening
 * and closing the Map flyout moves its tools off the board and back while
 * the camera lens stays put; an untouched live camera stays still.
 */
import { act, render, screen, within } from '@testing-library/react';

import type { IUnitToken } from '@/types/gameplay';

import { viewerKnownTokenHexes } from '@/components/gameplay/fogVisibility';
import { hexToPixel } from '@/constants/hexMap';
import { Facing, GameSide, TokenUnitType } from '@/types/gameplay';

import type { MapInteractionState } from '../useMapInteraction';
import type { ViewportFrame } from '../useMapInteraction.fitInsets';

import {
  BattleSurface,
  type IBattleSurface,
} from '../../compactBattle/BattleSurface';
import { Minimap } from '../../minimap/Minimap';
import { HexMapDisplay } from '../HexMapDisplay';
import {
  buildMapViewBox,
  cameraViewBox,
  fitBoardCamera,
  formatViewBox,
} from '../useMapInteraction.camera';
import { parseLayerTransform } from './mapViewport.test-helpers';

const RADIUS = 7;
const VIEWPORT = { width: 900, height: 600 };
/** A docked panel takes this much of the map's height. */
let dock = 0;
const FRAME_KEY = 'move-a';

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
  token({ unitId: 'north', position: { q: 0, r: -3 } }),
  token({ unitId: 'south', position: { q: 0, r: 3 } }),
  token({
    unitId: 'enemy',
    side: GameSide.Opponent,
    position: { q: 3, r: 0 },
  }),
];

// The order controls hug the bottom edge. A hosted order then adds rows,
// so the reservation grows upward while the viewport keeps its size.
const SMALL_ROW: ViewportFrame = { x: 8, y: 552, width: 884, height: 40 };
const LARGE_ROW: ViewportFrame = { x: 8, y: 360, width: 884, height: 232 };

let row: ViewportFrame = SMALL_ROW;
let controlsResized: (() => void) | undefined;
let mapResized: (() => void) | undefined;
const RealResizeObserver = global.ResizeObserver;

beforeEach(() => {
  row = SMALL_ROW;
  dock = 0;
  controlsResized = undefined;
  const realSvg = SVGElement.prototype.getBoundingClientRect;
  jest
    .spyOn(SVGElement.prototype, 'getBoundingClientRect')
    .mockImplementation(function (this: SVGElement) {
      if (this.getAttribute('data-testid') !== 'map-viewport-sizer') {
        return realSvg.call(this);
      }
      const layer = this.parentElement as HTMLElement;
      const { x, y, scale } = parseLayerTransform(layer.style.transform);
      // A browser gives the four sides of a scaled box in single precision.
      const width = Math.fround(VIEWPORT.width * scale);
      const height = Math.fround((VIEWPORT.height - dock) * scale);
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
  const realHtml = HTMLElement.prototype.getBoundingClientRect;
  jest
    .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
    .mockImplementation(function (this: HTMLElement) {
      if (this.getAttribute('data-testid') !== 'zoom-controls')
        return realHtml.call(this);
      return {
        left: row.x,
        top: row.y,
        x: row.x,
        y: row.y,
        width: row.width,
        height: row.height,
        right: row.x + row.width,
        bottom: row.y + row.height,
        toJSON: () => ({}),
      } as DOMRect;
    });
  // Real observeFitInsets wiring: it observes each marked control, and a
  // browser notifies that observer when the control's box changes.
  global.ResizeObserver = class {
    constructor(private readonly cb: ResizeObserverCallback) {}
    observe(element: Element): void {
      if (element.hasAttribute('data-map-fit-inset')) {
        controlsResized = () => this.cb([], this as unknown as ResizeObserver);
      }
      if (element.getAttribute('data-testid') === 'map-viewport-sizer') {
        mapResized = () =>
          this.cb(
            [
              {
                contentRect: {
                  width: VIEWPORT.width,
                  height: VIEWPORT.height - dock,
                },
              },
            ] as unknown as ResizeObserverEntry[],
            this as unknown as ResizeObserver,
          );
      }
    }
    unobserve(): void {}
    disconnect(): void {}
  } as unknown as typeof ResizeObserver;
});

afterEach(() => {
  global.ResizeObserver = RealResizeObserver;
  jest.restoreAllMocks();
});

/** The adaptive default framing clear of `insets`. */
function fitViewBoxClearOf(insets: readonly ViewportFrame[]): string {
  const viewBox = buildMapViewBox(RADIUS);
  const fit = fitBoardCamera(
    {
      hexes: viewerKnownTokenHexes(TOKENS),
      layers: { projectionMode: 'topDown', isometricRotationStep: 0 },
      viewBox,
      viewport: VIEWPORT,
      insets: [...insets],
    },
    'adaptive',
  );
  if (!fit) throw new Error('expected a fit');
  return formatViewBox(cameraViewBox({ ...fit.target, viewBox }));
}

/** The hosted (edge-controls) default framing clear of `inset`. */
const expectedFitViewBox = (inset: ViewportFrame): string =>
  fitViewBoxClearOf([inset]);

/** Every camera and control size the map has drawn with. */
const drawn: MapInteractionState[] = [];

function renderHostedMap(frameKey = FRAME_KEY) {
  drawn.length = 0;
  let interaction: MapInteractionState | null = null;
  const ready = (next: MapInteractionState) => {
    drawn.push(next);
    interaction = next;
  };
  const map = (key: string) => (
    <HexMapDisplay
      mapId="fit-insets-growth-map"
      defaultFrameKey={key}
      edgeControls
      radius={RADIUS}
      tokens={TOKENS as IUnitToken[]}
      selectedHex={null}
      onInteractionReady={ready}
    />
  );
  const view = render(map(frameKey));
  activate = (key) => view.rerender(map(key));
  return () => {
    if (!interaction) throw new Error('no interaction');
    return interaction;
  };
}
/** Gives the map on screen a new activation. */
let activate: (frameKey: string) => void;

const sizerViewBox = () =>
  screen.getByTestId('map-viewport-sizer').getAttribute('viewBox');

function screenCentre(viewBox: string, t: IUnitToken) {
  const [vx, vy, vw, vh] = viewBox.split(' ').map(Number);
  const s = Math.min(VIEWPORT.width / vw, VIEWPORT.height / vh);
  const world = hexToPixel(t.position.q, t.position.r);
  return {
    x: (world.x - vx) * s + (VIEWPORT.width - vw * s) / 2,
    y: (world.y - vy) * s + (VIEWPORT.height - vh * s) / 2,
  };
}

const inside = (p: { x: number; y: number }, r: ViewportFrame) =>
  p.x >= r.x && p.x <= r.x + r.width && p.y >= r.y && p.y <= r.y + r.height;

const growControls = () => {
  row = LARGE_ROW;
  act(() => controlsResized?.());
};

describe('HexMapDisplay default fit when the control reservation grows', () => {
  it('re-fits an automatic camera clear of the larger controls', () => {
    const interaction = renderHostedMap();
    const smallFit = expectedFitViewBox(SMALL_ROW);
    const largeFit = expectedFitViewBox(LARGE_ROW);
    expect(largeFit).not.toBe(smallFit);
    expect(sizerViewBox()).toBe(smallFit);
    // The old framing leaves a unit under the grown controls.
    expect(
      TOKENS.some((t) => inside(screenCentre(smallFit, t), LARGE_ROW)),
    ).toBe(true);
    expect(controlsResized).toBeDefined();
    const before = interaction();

    growControls();

    // Same frame key, viewport, projection and rotation: only the
    // reservation changed.
    const after = interaction();
    expect(after.viewportSize ?? VIEWPORT).toEqual(
      before.viewportSize ?? VIEWPORT,
    );
    expect(after.projectionMode).toBe('topDown');
    expect(after.isometricRotationStep).toBe(before.isometricRotationStep);
    expect(after.controlInsets).toContainEqual(LARGE_ROW);
    expect(sizerViewBox()).toBe(largeFit);
    for (const t of TOKENS) {
      const centre = screenCentre(sizerViewBox()!, t);
      expect(inside(centre, LARGE_ROW)).toBe(false);
    }
  });

  // Each further draw lays every unit name out again.
  it.each([0, 150])(
    'draws the controls, the map and the camera once when a dock takes %i px',
    (taken) => {
      renderHostedMap();
      drawn.length = 0;
      dock = taken;
      growControls();
      expect(sizerViewBox()).not.toBe(expectedFitViewBox(SMALL_ROW));
      expect(drawn.at(-1)!.controlInsets).toContainEqual(LARGE_ROW);
      expect(drawn.at(-1)!.viewportSize).toEqual({
        width: VIEWPORT.width,
        height: VIEWPORT.height - taken,
      });
      expect(drawn.length).toBe(1);
    },
  );

  it('draws once when the browser reports the map before the controls', () => {
    renderHostedMap();
    drawn.length = 0;
    dock = 150;
    row = LARGE_ROW;
    // One callback after the other, each with a draw of its own if it asks.
    act(() => mapResized?.());
    act(() => controlsResized?.());
    expect(drawn.at(-1)!.controlInsets).toContainEqual(LARGE_ROW);
    expect(drawn.length).toBe(1);
  });

  it('returns to exactly the same camera when the controls shrink back', () => {
    renderHostedMap();
    const before = sizerViewBox();
    act(() => {
      row = LARGE_ROW;
      controlsResized?.();
      // The map still shows its last camera, scaled to the new one.
      row = SMALL_ROW;
      controlsResized?.();
    });
    expect(sizerViewBox()).toBe(before);
  });

  it('draws a new activation once, clear of the controls it brings', () => {
    renderHostedMap();
    drawn.length = 0;
    row = LARGE_ROW;
    activate('move-b');
    act(() => controlsResized?.());
    expect(sizerViewBox()).toBe(expectedFitViewBox(LARGE_ROW));
    expect(drawn.length).toBe(1);
  });

  it.each(['pan', 'zoom'])(
    'keeps a camera after a manual %s where the player put it',
    (action) => {
      const interaction = renderHostedMap();
      expect(sizerViewBox()).toBe(expectedFitViewBox(SMALL_ROW));
      act(() => {
        if (action === 'pan') interaction().panBy(90, 45);
        else interaction().zoomTo(interaction().zoom * 0.8);
      });
      const manual = sizerViewBox();
      expect(manual).not.toBe(expectedFitViewBox(SMALL_ROW));

      growControls();

      // Labels follow the new controls; the camera does not move.
      expect(interaction().controlInsets).toContainEqual(LARGE_ROW);
      expect(sizerViewBox()).toBe(manual);
      expect(sizerViewBox()).not.toBe(expectedFitViewBox(LARGE_ROW));
    },
  );
});

// A full desktop battle: `desktop` is only the physical size flag.
const DESKTOP_SURFACE: IBattleSurface = {
  desktop: true,
  panel: null,
  hud: null,
  map: null,
  facing: null,
  menu: null,
  commit: null,
  inspect: () => undefined,
  activeId: null,
  focusedId: null,
  movementActor: null,
  canFocus: () => false,
  focusUnit: () => undefined,
};

function renderDesktopBattleMap() {
  let interaction: MapInteractionState | null = null;
  const map = (surface: IBattleSurface) => (
    <BattleSurface.Provider value={surface}>
      <HexMapDisplay
        mapId="fit-insets-map-overlay"
        overlayChildren={surface.hud}
        defaultFrameKey={FRAME_KEY}
        radius={RADIUS}
        tokens={TOKENS as IUnitToken[]}
        selectedHex={null}
        onInteractionReady={(next) => {
          interaction = next;
        }}
      />
    </BattleSurface.Provider>
  );
  const view = render(map(DESKTOP_SURFACE));
  return {
    interaction: () => {
      if (!interaction) throw new Error('no interaction');
      return interaction;
    },
    setSurface: async (surface: IBattleSurface) => {
      view.rerender(map(surface));
      // Let the control observers (mutation and resize) report the new
      // footprint, as a browser would after the overlay commits.
      await act(async () => {});
      act(() => controlsResized?.());
    },
  };
}

describe('HexMapDisplay default camera when the Map flyout opens and closes', () => {
  let host: HTMLDivElement;
  beforeEach(() => {
    host = document.createElement('div');
    host.setAttribute('data-testid', 'battle-map-panel-host');
    document.body.appendChild(host);
  });
  afterEach(() => host.remove());

  it('keeps labels clear of the visible minimap without reframing the board', async () => {
    const { interaction, setSurface } = renderDesktopBattleMap();
    const fitted = sizerViewBox();
    const original = interaction().controlInsets;
    const overview = { x: 60, y: 60, width: 70, height: 60 };
    await setSurface({
      ...DESKTOP_SURFACE,
      hud: (
        <Minimap
          radius={RADIUS}
          compact
          tokens={TOKENS}
          camera={{ zoom: 1, pan: { x: 0, y: 0 } }}
          onCenterAt={jest.fn()}
          onDragPan={jest.fn()}
        />
      ),
    });
    const minimap = screen.getByTestId('minimap');
    minimap.getBoundingClientRect = () =>
      ({ ...overview, left: overview.x, top: overview.y }) as DOMRect;
    act(() => controlsResized?.());
    expect(interaction().controlInsets).toContainEqual(overview);
    expect(sizerViewBox()).toBe(fitted);

    // A yielded minimap is still measurable. Its label space must be released.
    await act(async () => {
      minimap.setAttribute('aria-hidden', 'true');
    });
    expect(interaction().controlInsets).toEqual(original);
    await act(async () => {
      minimap.removeAttribute('aria-hidden');
    });
    expect(interaction().controlInsets).toContainEqual(overview);
    await setSurface(DESKTOP_SURFACE);
    expect(interaction().controlInsets).toEqual(original);
    expect(sizerViewBox()).toBe(fitted);
  });

  it('keeps an untouched default camera still while the Map tools open in the flyout and close', async () => {
    const { interaction, setSurface } = renderDesktopBattleMap();
    const mapRoot = screen.getByTestId('hex-map-container');
    // The round controls, never the edge strip, at desktop width.
    expect(within(mapRoot).getByTestId('compact-lens')).toBeInTheDocument();
    expect(mapRoot.querySelector('[data-desktop-controls]')).toBeNull();
    expect(within(mapRoot).queryByTestId('zoom-controls')).toBeNull();
    const fitted = sizerViewBox();
    const zoom = interaction().zoom;

    await setSurface({
      ...DESKTOP_SURFACE,
      panel: 'map',
      map: host,
      mapSection: 'View',
    });
    expect(within(host).getByTestId('zoom-controls')).toBeInTheDocument();
    expect(within(mapRoot).queryByTestId('zoom-controls')).toBeNull();
    expect(within(mapRoot).getByTestId('compact-lens')).toBeInTheDocument();
    expect(sizerViewBox()).toBe(fitted);
    expect(interaction().zoom).toBe(zoom);

    // The closed Map host stays mounted (hidden by its panel), off the board.
    await setSurface({ ...DESKTOP_SURFACE, panel: null, map: host });
    expect(within(mapRoot).queryByTestId('zoom-controls')).toBeNull();
    expect(sizerViewBox()).toBe(fitted);
    expect(interaction().zoom).toBe(zoom);
  });
});
