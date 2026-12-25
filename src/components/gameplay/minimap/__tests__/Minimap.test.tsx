/**
 * The minimap as a locator: a board-shaped frame with no dead padding,
 * the real board silhouette, a viewport rectangle that matches what the
 * main map shows, quiet team contacts, and a yield when it would sit on
 * the camera toolbar.
 */
import { fireEvent, render, screen } from '@testing-library/react';

import { generateHexesInRadius } from '@/components/gameplay/HexMapDisplay/renderHelpers';
import { GameSide, TokenUnitType, type IUnitToken } from '@/types/gameplay';

import { Minimap } from '../Minimap';
import {
  MINIMAP_HOST_FRACTION,
  MINIMAP_MIN_SIDE,
  MINIMAP_SIZE,
  minimapBoundsForRadius,
  minimapFitSide,
  minimapFrameSize,
  viewportRectOnMinimap,
  worldBoundsForRadius,
} from '../minimapGeometry';

function token(
  unitId: string,
  side: GameSide,
  extra: Partial<IUnitToken> = {},
): IUnitToken {
  return {
    unitId,
    name: unitId,
    side,
    position: { q: 0, r: 0 },
    facing: 0,
    isSelected: false,
    isValidTarget: false,
    isDestroyed: false,
    designation: unitId,
    unitType: TokenUnitType.Mech,
    ...extra,
  } as IUnitToken;
}

function renderMinimap(tokens: readonly IUnitToken[] = []): void {
  render(
    <div data-testid="host">
      <Minimap
        radius={7}
        tokens={tokens}
        camera={{ zoom: 1, pan: { x: 0, y: 0 } }}
        onCenterAt={jest.fn()}
        onDragPan={jest.fn()}
      />
      <div data-testid="zoom-controls" />
    </div>,
  );
}

type Rect = Pick<DOMRect, 'left' | 'top' | 'right' | 'bottom'>;

function stubRect(el: Element, rect: Rect): void {
  el.getBoundingClientRect = () =>
    ({
      ...rect,
      x: rect.left,
      y: rect.top,
      width: rect.right - rect.left,
      height: rect.bottom - rect.top,
      toJSON: () => ({}),
    }) as DOMRect;
}

describe('Minimap frame and board', () => {
  it('fits its frame to the board, not a fixed square', () => {
    const frame = minimapFrameSize(minimapBoundsForRadius(7));
    expect(Math.max(frame.width, frame.height)).toBe(MINIMAP_SIZE);
    expect(frame.width).toBeLessThan(frame.height);
    expect(MINIMAP_SIZE).toBeLessThan(200);

    renderMinimap();
    const svg = screen.getByTestId('minimap-svg');
    expect(Number(svg.getAttribute('width'))).toBe(frame.width);
    expect(Number(svg.getAttribute('height'))).toBe(frame.height);
  });

  it('draws the real board silhouette, one hex per board cell', () => {
    renderMinimap();
    const board = screen.getByTestId('minimap-board');
    expect(board).toHaveAttribute(
      'data-hex-count',
      String(generateHexesInRadius(7).length),
    );
    expect((board.getAttribute('d') ?? '').match(/M/g)).toHaveLength(
      generateHexesInRadius(7).length,
    );
  });

  it('trims the camera padding: the locator bounds sit inside the camera bounds', () => {
    const tight = minimapBoundsForRadius(7);
    const camera = worldBoundsForRadius(7);
    expect(tight.width).toBeLessThan(camera.width);
    expect(tight.height).toBeLessThan(camera.height);
  });
});

describe('Minimap viewport rectangle', () => {
  it('widens to the viewport aspect the main map letterboxes into', () => {
    const bounds = minimapBoundsForRadius(7);
    const frame = minimapFrameSize(bounds);
    const camera = {
      viewBox: worldBoundsForRadius(7),
      zoom: 2,
      pan: { x: 0, y: 0 },
    };
    const square = viewportRectOnMinimap(camera, bounds, frame);
    const wide = viewportRectOnMinimap(
      { ...camera, viewportAspect: 3 },
      bounds,
      frame,
    );
    expect(wide.width / wide.height).toBeCloseTo(3, 5);
    expect(wide.height).toBeCloseTo(square.height, 5);
    expect(wide.x + wide.width / 2).toBeCloseTo(square.x + square.width / 2, 5);
  });
});

describe('Minimap contacts', () => {
  it('uses the steel palette and draws last-known contacts hollow', () => {
    renderMinimap([
      token('own', GameSide.Player),
      token('ghost', GameSide.Opponent, {
        fogStatus: 'lastKnown',
        lastKnownPosition: { q: 2, r: -1 },
        position: { q: 4, r: -2 },
      }),
    ]);
    const own = screen.getByTestId('minimap-dot-own');
    expect(own.getAttribute('fill')).not.toBe('#3b82f6');
    expect(own).toHaveAttribute('fill', 'var(--tactical-allied)');
    expect(own).toHaveAttribute('stroke', 'var(--tactical-surface)');
    const ghost = screen.getByTestId('minimap-dot-ghost');
    expect(ghost).toHaveAttribute('fill', 'none');
    expect(ghost).toHaveAttribute('data-fog-status', 'lastKnown');
  });
});

describe('Minimap yields to the camera toolbar', () => {
  const original = HTMLElement.prototype.getBoundingClientRect;
  afterEach(() => {
    HTMLElement.prototype.getBoundingClientRect = original;
  });

  function renderWithControlsAt(controls: Rect): HTMLElement {
    // Stub before mount: the minimap measures in its first effect.
    HTMLElement.prototype.getBoundingClientRect = function stub(
      this: HTMLElement,
    ) {
      const id = this.dataset.testid;
      const rect: Rect =
        id === 'minimap'
          ? { left: 400, top: 12, right: 588, bottom: 212 }
          : id === 'zoom-controls'
            ? controls
            : { left: 0, top: 0, right: 0, bottom: 0 };
      return {
        ...rect,
        x: rect.left,
        y: rect.top,
        width: rect.right - rect.left,
        height: rect.bottom - rect.top,
        toJSON: () => ({}),
      } as DOMRect;
    };
    renderMinimap();
    return screen.getByTestId('minimap');
  }

  it('stays when the toolbar sits clear below it', () => {
    const minimap = renderWithControlsAt({
      left: 490,
      top: 300,
      right: 588,
      bottom: 588,
    });
    expect(minimap).not.toHaveAttribute('data-minimap-yielded');
  });

  it('yields when the toolbar would sit under it', () => {
    const minimap = renderWithControlsAt({
      left: 490,
      top: 180,
      right: 588,
      bottom: 470,
    });
    expect(minimap).toHaveAttribute('data-minimap-yielded', 'true');
    expect(minimap).toHaveAttribute('aria-hidden', 'true');
  });

  it('keeps unmeasured layouts (jsdom zero boxes) visible', () => {
    renderMinimap();
    expect(screen.getByTestId('minimap')).not.toHaveAttribute(
      'data-minimap-yielded',
    );
  });
});

describe('Minimap fits small map areas', () => {
  const descriptors = {
    clientWidth: Object.getOwnPropertyDescriptor(
      HTMLElement.prototype,
      'clientWidth',
    ),
    clientHeight: Object.getOwnPropertyDescriptor(
      HTMLElement.prototype,
      'clientHeight',
    ),
  };
  afterEach(() => {
    for (const [key, descriptor] of Object.entries(descriptors)) {
      if (descriptor) {
        Object.defineProperty(HTMLElement.prototype, key, descriptor);
      }
    }
  });

  function renderInHost(width: number, height: number): HTMLElement {
    // Stub before mount: the minimap measures its host in its first effect.
    const size = (el: HTMLElement, value: number): number =>
      el.dataset.testid === 'host' ? value : 0;
    Object.defineProperty(HTMLElement.prototype, 'clientWidth', {
      configurable: true,
      get(this: HTMLElement) {
        return size(this, width);
      },
    });
    Object.defineProperty(HTMLElement.prototype, 'clientHeight', {
      configurable: true,
      get(this: HTMLElement) {
        return size(this, height);
      },
    });
    renderMinimap();
    return screen.getByTestId('minimap');
  }

  function svgSize(): { width: number; height: number } {
    const svg = screen.getByTestId('minimap-svg');
    return {
      width: Number(svg.getAttribute('width')),
      height: Number(svg.getAttribute('height')),
    };
  }

  it('keeps the 184px frame when the map area has room', () => {
    const minimap = renderInHost(1000, 600);
    const { width, height } = svgSize();
    expect(Math.max(width, height)).toBeCloseTo(MINIMAP_SIZE, 5);
    expect(minimap).not.toHaveAttribute('data-minimap-yielded');
  });

  it('shrinks to a corner locator on a 320px phone map', () => {
    const minimap = renderInHost(320, 375);
    const { width, height } = svgSize();
    expect(width).toBeLessThanOrEqual(320 * MINIMAP_HOST_FRACTION.width);
    expect(height).toBeLessThanOrEqual(375 * MINIMAP_HOST_FRACTION.height);
    expect(Math.max(width, height)).toBeGreaterThanOrEqual(MINIMAP_MIN_SIDE);
    // The board keeps its aspect: one scale for both axes.
    const full = minimapFrameSize(minimapBoundsForRadius(7));
    expect(width / height).toBeCloseTo(full.width / full.height, 5);
    expect(minimap).not.toHaveAttribute('data-minimap-yielded');
  });

  it('yields without unmounting when even the small locator does not fit', () => {
    const minimap = renderInHost(200, 375);
    expect(minimap).toHaveAttribute('data-minimap-yielded', 'true');
    expect(minimap).toHaveAttribute('aria-hidden', 'true');
    expect(minimap.className).toMatch(/\bpointer-events-none\b/);
  });

  it('fits by the tighter of width and height', () => {
    const bounds = minimapBoundsForRadius(7);
    expect(minimapFitSide(bounds)).toBe(MINIMAP_SIZE);
    expect(minimapFitSide(bounds, { width: 1000, height: 600 })).toBe(
      MINIMAP_SIZE,
    );
    const short = minimapFrameSize(
      bounds,
      minimapFitSide(bounds, { width: 1000, height: 260 }) ?? 0,
    );
    expect(short.height).toBeCloseTo(260 * MINIMAP_HOST_FRACTION.height, 5);
    expect(minimapFitSide(bounds, { width: 200, height: 375 })).toBeNull();
  });
});

describe('Minimap colours', () => {
  it('paints the frame, board, contacts and viewport from tactical tokens', () => {
    renderMinimap([
      token('own', GameSide.Player, { isSelected: true }),
      token('foe', GameSide.Opponent, { position: { q: 2, r: -1 } }),
    ]);
    const minimap = screen.getByTestId('minimap');
    const rawHex = /#[0-9a-fA-F]{3,8}\b/;
    for (const el of [minimap, ...Array.from(minimap.querySelectorAll('*'))]) {
      for (const attr of ['class', 'fill', 'stroke']) {
        expect(el.getAttribute(attr) ?? '').not.toMatch(rawHex);
      }
    }
    expect(minimap.className).toMatch(/\bbg-tactical-surface\/90\b/);
    expect(screen.getByTestId('minimap-board')).toHaveAttribute(
      'fill',
      'var(--tactical-surface-raised)',
    );
    expect(screen.getByTestId('minimap-dot-foe')).toHaveAttribute(
      'fill',
      'var(--tactical-opposing)',
    );
    expect(screen.getByTestId('minimap-dot-own')).toHaveAttribute(
      'stroke',
      'var(--tactical-primary)',
    );
    expect(screen.getByTestId('minimap-viewport-rect')).toHaveAttribute(
      'stroke',
      'var(--tactical-primary)',
    );
  });
});

describe('Minimap viewport drag', () => {
  afterEach(() => jest.useRealTimers());

  it('pans at most once per 66 ms while the pointer keeps moving', () => {
    jest.useFakeTimers();
    const panned: number[] = [];
    render(
      <Minimap
        radius={7}
        tokens={[]}
        camera={{ zoom: 1, pan: { x: 0, y: 0 } }}
        onCenterAt={jest.fn()}
        onDragPan={() => panned.push(Date.now())}
      />,
    );
    const svg = screen.getByTestId('minimap-svg');
    const frame = minimapFrameSize(minimapBoundsForRadius(7));
    stubRect(svg, {
      left: 0,
      top: 0,
      right: frame.width,
      bottom: frame.height,
    });
    // jsdom has no PointerEvent; the handlers read only these fields.
    const pointer = (type: string, x: number) =>
      Object.assign(
        new MouseEvent(type, {
          bubbles: true,
          button: 0,
          clientX: frame.width / 2 + x,
          clientY: frame.height / 2,
        }),
        { pointerId: 1 },
      );
    fireEvent(svg, pointer('pointerdown', 0));
    for (let move = 1; move <= 60; move++) {
      fireEvent(svg, pointer('pointermove', move % 5));
      jest.advanceTimersByTime(16);
    }

    const gaps = panned.slice(1).map((time, i) => time - panned[i]);
    expect(panned.length).toBeGreaterThan(5);
    expect(Math.min(...gaps)).toBeGreaterThanOrEqual(66);
  });
});
