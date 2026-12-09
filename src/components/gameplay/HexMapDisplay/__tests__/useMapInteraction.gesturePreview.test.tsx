import { act, fireEvent, render, screen } from '@testing-library/react';
import React from 'react';

import type { MapInteractionState } from '../useMapInteraction';

import { HexMapDisplay } from '../HexMapDisplay';
import {
  overscanCoversViewport,
  overscanViewBox,
  screenTransformBetweenViewBoxes,
  type ViewBox,
} from '../useMapInteraction.camera';
import {
  MAP_OVERSCAN_PX,
  WHEEL_COMMIT_DELAY_MS,
} from '../useMapInteraction.gesturePreview';
import { DRAG_CAPTURE_THRESHOLD_PX } from '../useMapInteraction.handlers';

// Screen position of a world point for an svg box of `size` with the
// default preserveAspectRatio (xMidYMid meet).
function toScreen(
  world: { x: number; y: number },
  v: ViewBox,
  size: { width: number; height: number },
): { x: number; y: number } {
  const k = Math.min(size.width / v.width, size.height / v.height);
  return {
    x: (world.x - v.x) * k + (size.width - v.width * k) / 2,
    y: (world.y - v.y) * k + (size.height - v.height * k) / 2,
  };
}

describe('screenTransformBetweenViewBoxes', () => {
  const cases: ReadonlyArray<{
    readonly name: string;
    readonly from: ViewBox;
    readonly to: ViewBox;
    readonly size: { width: number; height: number };
  }> = [
    {
      name: 'pan, wide box (letterboxed left/right)',
      from: { x: -500, y: -400, width: 1000, height: 800 },
      to: { x: -430, y: -455, width: 1000, height: 800 },
      size: { width: 1280, height: 776 },
    },
    {
      name: 'zoom in about an off-centre point, tall box',
      from: { x: -500, y: -400, width: 1000, height: 800 },
      to: { x: -380, y: -250, width: 600, height: 480 },
      size: { width: 390, height: 844 },
    },
    {
      name: 'zoom out and pan together',
      from: { x: -200, y: -160, width: 400, height: 320 },
      to: { x: -640, y: -300, width: 1100, height: 880 },
      size: { width: 900, height: 900 },
    },
  ];

  it.each(cases)(
    'puts every board point where the committed viewBox will ($name)',
    ({ from, to, size }) => {
      const t = screenTransformBetweenViewBoxes(from, to, size);
      expect(t).not.toBeNull();
      for (const world of [
        { x: 0, y: 0 },
        { x: -321, y: 187 },
        { x: 455, y: -390 },
      ]) {
        const before = toScreen(world, from, size);
        const after = toScreen(world, to, size);
        expect(before.x * t!.scale + t!.x).toBeCloseTo(after.x, 6);
        expect(before.y * t!.scale + t!.y).toBeCloseTo(after.y, 6);
      }
    },
  );

  it('is the identity for an unchanged camera and null before layout', () => {
    const v = { x: -10, y: -10, width: 20, height: 20 };
    expect(
      screenTransformBetweenViewBoxes(v, v, { width: 300, height: 200 }),
    ).toEqual({ x: 0, y: 0, scale: 1 });
    expect(
      screenTransformBetweenViewBoxes(v, v, { width: 0, height: 0 }),
    ).toBeNull();
  });
});

describe('overscan', () => {
  it.each([
    { width: 1280, height: 720 },
    { width: 390, height: 844 },
  ])('draws the viewport exactly as the plain viewBox does (%o)', (size) => {
    const v = { x: -500, y: -400, width: 1000, height: 800 };
    const margin = 150;
    const big = overscanViewBox(v, size, margin);
    const bigSize = {
      width: size.width + 2 * margin,
      height: size.height + 2 * margin,
    };
    for (const world of [
      { x: 0, y: 0 },
      { x: -480, y: 390 },
      { x: 333, y: -111 },
    ]) {
      const plain = toScreen(world, v, size);
      const over = toScreen(world, big, bigSize);
      expect(over.x - margin).toBeCloseTo(plain.x, 6);
      expect(over.y - margin).toBeCloseTo(plain.y, 6);
    }
  });

  it('covers the viewport until a move or zoom-out passes the margin', () => {
    const size = { width: 400, height: 300 };
    const t = (x: number, y: number, scale = 1) => ({ x, y, scale });
    expect(overscanCoversViewport(t(0, 0), size, 150)).toBe(true);
    expect(overscanCoversViewport(t(150, -150), size, 150)).toBe(true);
    expect(overscanCoversViewport(t(151, 0), size, 150)).toBe(false);
    expect(overscanCoversViewport(t(0, -151), size, 150)).toBe(false);
    // Zooming out about the centre by 0.9 pulls each edge in 20/15 px.
    expect(overscanCoversViewport(t(20, 15, 0.9), size, 150)).toBe(true);
    expect(overscanCoversViewport(t(200, 150, 0), size, 150)).toBe(false);
  });
});

describe('map camera gesture preview', () => {
  function renderMap(extraClass = ''): {
    readonly interaction: () => MapInteractionState;
    readonly rerender: (extraClass: string) => void;
  } {
    let latest: MapInteractionState | null = null;
    const element = (cls: string): React.ReactElement => (
      <HexMapDisplay
        mapId="gesture-preview"
        radius={6}
        tokens={[]}
        selectedHex={null}
        className={cls}
        onInteractionReady={(next) => {
          latest = next;
        }}
      />
    );
    const view = render(element(extraClass));
    jest
      .spyOn(screen.getByTestId('map-viewport-sizer'), 'getBoundingClientRect')
      .mockReturnValue({ left: 0, top: 0, width: 400, height: 300 } as DOMRect);
    return {
      interaction: () => {
        if (!latest) throw new Error('no interaction yet');
        return latest;
      },
      rerender: (cls) => view.rerender(element(cls)),
    };
  }

  const layer = (): HTMLElement => screen.getByTestId('map-camera-layer');
  const grid = (): HTMLElement => screen.getByTestId('hex-grid');

  it('moves the board layer during a drag and commits the viewBox once on release', () => {
    const { interaction } = renderMap();
    act(() => interaction().zoomTo(2));
    const viewBoxBefore = grid().getAttribute('viewBox');

    fireEvent.mouseDown(grid(), { button: 0, clientX: 200, clientY: 150 });
    for (let step = 1; step <= 5; step += 1) {
      fireEvent.mouseMove(grid(), {
        buttons: 1,
        clientX: 200 + step * 10,
        clientY: 150 + step * 4,
      });
    }

    // Mid-drag: the board is visibly moved, the svg is not re-laid out.
    expect(layer().style.transform).toMatch(
      /^translate\([\d.]+px, [\d.]+px\) scale\(1\)$/,
    );
    expect(grid().getAttribute('viewBox')).toBe(viewBoxBefore);
    expect(interaction().pan).toEqual({ x: 0, y: 0 });

    fireEvent.mouseUp(grid());

    expect(interaction().pan).toEqual({ x: 50, y: 20 });
    expect(grid().getAttribute('viewBox')).not.toBe(viewBoxBefore);
    expect(layer().style.transform).toBe('');
  });

  it('keeps the drag when something else re-renders the map mid-gesture', () => {
    const { interaction, rerender } = renderMap();
    act(() => interaction().zoomTo(2));

    fireEvent.mouseDown(grid(), { button: 0, clientX: 100, clientY: 100 });
    fireEvent.mouseMove(grid(), { buttons: 1, clientX: 130, clientY: 110 });
    rerender('h-96');
    const transformAfterRerender = layer().style.transform;
    expect(transformAfterRerender).not.toBe('');
    fireEvent.mouseMove(grid(), { buttons: 1, clientX: 140, clientY: 120 });
    fireEvent.mouseUp(grid());

    expect(interaction().pan).toEqual({ x: 40, y: 20 });
  });

  it('a click without movement commits nothing', () => {
    const { interaction } = renderMap();
    const before = interaction();
    fireEvent.mouseDown(grid(), { button: 0, clientX: 100, clientY: 100 });
    fireEvent.mouseUp(grid());
    expect(interaction()).toBe(before);
    expect(layer().style.transform).toBe('');
  });

  describe('pointer capture', () => {
    // jsdom has neither PointerEvent nor pointer capture.
    function pointerDown(pointerType: string): void {
      const ev = new MouseEvent('pointerdown', { bubbles: true });
      Object.defineProperties(ev, {
        pointerId: { value: 7 },
        pointerType: { value: pointerType },
      });
      fireEvent(grid(), ev);
    }
    function withCaptureSpy(): jest.Mock {
      const spy = jest.fn();
      Object.defineProperty(grid(), 'setPointerCapture', {
        value: spy,
        configurable: true,
      });
      return spy;
    }

    it('captures the mouse once a drag passes the threshold, once', () => {
      renderMap();
      const capture = withCaptureSpy();

      pointerDown('mouse');
      fireEvent.mouseDown(grid(), { button: 0, clientX: 100, clientY: 100 });
      fireEvent.mouseMove(grid(), { buttons: 1, clientX: 102, clientY: 101 });
      expect(capture).not.toHaveBeenCalled();

      fireEvent.mouseMove(grid(), {
        buttons: 1,
        clientX: 100 + DRAG_CAPTURE_THRESHOLD_PX,
        clientY: 100,
      });
      fireEvent.mouseMove(grid(), { buttons: 1, clientX: 140, clientY: 100 });
      fireEvent.mouseUp(grid());

      expect(capture).toHaveBeenCalledTimes(1);
      expect(capture).toHaveBeenCalledWith(7);
    });

    it('leaves a click and a touch pointer uncaptured', () => {
      renderMap();
      const capture = withCaptureSpy();

      pointerDown('mouse');
      fireEvent.mouseDown(grid(), { button: 0, clientX: 100, clientY: 100 });
      fireEvent.mouseUp(grid());
      // A later mouse drag without a fresh pointerdown (stale id) and a
      // touch-sourced press must not capture either.
      fireEvent.mouseDown(grid(), { button: 0, clientX: 100, clientY: 100 });
      fireEvent.mouseMove(grid(), { buttons: 1, clientX: 160, clientY: 100 });
      fireEvent.mouseUp(grid());
      pointerDown('touch');
      fireEvent.mouseDown(grid(), { button: 0, clientX: 100, clientY: 100 });
      fireEvent.mouseMove(grid(), { buttons: 1, clientX: 160, clientY: 100 });
      fireEvent.mouseUp(grid());

      expect(capture).not.toHaveBeenCalled();
    });
  });

  it('measures the viewport on mount, before the resize observer reports', () => {
    // The jest ResizeObserver mock never calls back.
    const rect = jest
      .spyOn(SVGElement.prototype, 'getBoundingClientRect')
      .mockReturnValue({ left: 0, top: 0, width: 400, height: 300 } as DOMRect);
    try {
      const { interaction } = renderMap();
      expect(interaction().overscan).toBe(MAP_OVERSCAN_PX);
      expect(interaction().viewportSize).toEqual({ width: 400, height: 300 });
    } finally {
      rect.mockRestore();
    }
  });

  describe('with a laid-out viewport (overscan on)', () => {
    const RealResizeObserver = global.ResizeObserver;
    beforeEach(() => {
      global.ResizeObserver = class {
        constructor(private readonly cb: ResizeObserverCallback) {}
        observe(): void {
          this.cb(
            [
              {
                contentRect: { width: 400, height: 300 },
              } as ResizeObserverEntry,
            ],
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

    it('draws the board svg overscanned and keeps the sizer as the layout box', () => {
      const { interaction } = renderMap();
      expect(interaction().overscan).toBe(MAP_OVERSCAN_PX);
      expect(grid().style.left).toBe(`-${MAP_OVERSCAN_PX}px`);
      expect(grid().style.width).toBe(`${400 + 2 * MAP_OVERSCAN_PX}px`);
      expect(grid().getAttribute('viewBox')).not.toBe(
        interaction().transformedViewBox,
      );
      expect(
        screen.getByTestId('map-viewport-sizer').getAttribute('viewBox'),
      ).toBe(interaction().transformedViewBox);
    });

    it('commits mid-drag instead of moving past the overscan', () => {
      const { interaction } = renderMap();
      act(() => interaction().zoomTo(2));

      fireEvent.mouseDown(grid(), { button: 0, clientX: 100, clientY: 100 });
      // Small move: previewed only.
      fireEvent.mouseMove(grid(), { buttons: 1, clientX: 110, clientY: 100 });
      expect(interaction().pan).toEqual({ x: 0, y: 0 });
      expect(layer().style.transform).not.toBe('');

      // A long move would expose a blank edge: the pan lands now.
      fireEvent.mouseMove(grid(), { buttons: 1, clientX: 900, clientY: 100 });
      expect(interaction().pan.x).toBeGreaterThan(0);
      expect(layer().style.transform).toBe('');

      fireEvent.mouseUp(grid());
      expect(interaction().pan.x).toBeGreaterThan(0);
    });
  });

  describe('wheel', () => {
    beforeEach(() => jest.useFakeTimers());
    afterEach(() => jest.useRealTimers());

    it('scales the board per tick and commits the zoom when the ticks stop', () => {
      const { interaction } = renderMap();
      const wheel = (): void => {
        act(() => {
          grid().dispatchEvent(
            new WheelEvent('wheel', {
              bubbles: true,
              cancelable: true,
              deltaY: -100,
              clientX: 300,
              clientY: 100,
            }),
          );
        });
      };

      wheel();
      wheel();
      expect(layer().style.transform).toMatch(/scale\(1\.21\d*\)$/);
      expect(interaction().zoom).toBe(1);

      act(() => jest.advanceTimersByTime(WHEEL_COMMIT_DELAY_MS - 1));
      expect(interaction().zoom).toBe(1);
      act(() => jest.advanceTimersByTime(1));

      expect(interaction().zoom).toBeCloseTo(1.21, 6);
      expect(layer().style.transform).toBe('');
      // Anchored on the cursor (right of and above centre), not the centre.
      expect(interaction().pan.x).toBeLessThan(0);
      expect(interaction().pan.y).toBeGreaterThan(0);
    });
  });
});
