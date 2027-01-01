import {
  act,
  fireEvent,
  render,
  renderHook,
  screen,
} from '@testing-library/react';
import React from 'react';

import { useCameraControls } from '@/hooks/useCameraControls';
import { hexagonOf } from '@/utils/gameplay/boardShape';

import type { MapInteractionState } from '../useMapInteraction';

import { HexMapDisplay } from '../HexMapDisplay';
import {
  overscanCoversViewport,
  overscanViewBox,
  screenTransformBetweenViewBoxes,
  type ViewBox,
} from '../useMapInteraction.camera';
import {
  FOCUS_BUMP_ZOOM,
  FOCUS_MIN_ZOOM,
} from '../useMapInteraction.constants';
import {
  MAP_OVERSCAN_PX,
  WHEEL_COMMIT_DELAY_MS,
} from '../useMapInteraction.gesturePreview';
import { DRAG_CAPTURE_THRESHOLD_PX } from '../useMapInteraction.pointer';
import {
  parseLayerTransform,
  stubMapViewport,
} from './mapViewport.test-helpers';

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
    readonly unmount: () => void;
  } {
    let latest: MapInteractionState | null = null;
    const element = (cls: string): React.ReactElement => (
      <HexMapDisplay
        mapId="gesture-preview"
        size={hexagonOf(3)}
        tokens={[]}
        selectedHex={null}
        className={cls}
        onInteractionReady={(next) => {
          latest = next;
        }}
      />
    );
    const view = render(element(extraClass));
    stubMapViewport(400, 300);
    return {
      interaction: () => {
        if (!latest) throw new Error('no interaction yet');
        return latest;
      },
      rerender: (cls) => view.rerender(element(cls)),
      unmount: () => view.unmount(),
    };
  }

  const layer = (): HTMLElement => screen.getByTestId('map-camera-layer');
  const grid = (): HTMLElement => screen.getByTestId('hex-grid');
  const wheelAt = (clientX: number, clientY: number, deltaY = -100): void => {
    act(() => {
      grid().dispatchEvent(
        new WheelEvent('wheel', {
          bubbles: true,
          cancelable: true,
          deltaY,
          clientX,
          clientY,
        }),
      );
    });
  };

  it.each(['mouse', 'touch'])(
    'keeps the board point under a dragging %s at every zoom',
    (pointer) => {
      const { interaction } = renderMap();
      for (const zoom of [1.5, 3]) {
        act(() => interaction().zoomTo(zoom));
        const from = { x: 180, y: 160 };
        const to = { x: 230, y: 130 };
        const held = worldAt(interaction().transformedViewBox, from);
        const at = ({ x, y }: typeof from) =>
          pointer === 'mouse'
            ? { button: 0, buttons: 1, clientX: x, clientY: y }
            : { touches: [{ clientX: x, clientY: y }] };
        if (pointer === 'mouse') {
          fireEvent.mouseDown(grid(), at(from));
          fireEvent.mouseMove(grid(), at(to));
          fireEvent.mouseUp(grid());
        } else {
          fireEvent.touchStart(grid(), at(from));
          fireEvent.touchMove(grid(), at(to));
          fireEvent.touchEnd(grid(), { touches: [] });
        }
        const now = worldAt(interaction().transformedViewBox, to);
        expect(now.x).toBeCloseTo(held.x, 6);
        expect(now.y).toBeCloseTo(held.y, 6);
      }
    },
  );

  it('keeps the board point between two pinching fingers', () => {
    const { interaction } = renderMap();
    act(() => interaction().zoomTo(1.5));
    const middle = { x: 260, y: 110 };
    const held = worldAt(interaction().transformedViewBox, middle);
    const fingers = (gap: number) => ({
      touches: [
        { clientX: middle.x - gap, clientY: middle.y },
        { clientX: middle.x + gap, clientY: middle.y },
      ],
    });
    fireEvent.touchStart(grid(), fingers(40));
    for (const gap of [50, 60, 70]) fireEvent.touchMove(grid(), fingers(gap));
    fireEvent.touchEnd(grid(), { touches: [] });

    expect(interaction().zoom).toBeCloseTo((1.5 * 70) / 40, 6);
    const now = worldAt(interaction().transformedViewBox, middle);
    expect(now.x).toBeCloseTo(held.x, 6);
    expect(now.y).toBeCloseTo(held.y, 6);
  });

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

    expect(movedOnScreen(interaction())).toEqual({ x: 50, y: 20 });
    expect(grid().getAttribute('viewBox')).not.toBe(viewBoxBefore);
    expect(layer().style.transform).toBe('');
  });

  // A layer kept promoted at rest costs the map and the controls over it
  // LCD text antialiasing (Chrome disallows it on a will-change: transform
  // layer and on content composited over one), so it is promoted only while
  // a preview transform is drawn.
  it('promotes the board layer only while a gesture preview is drawn', () => {
    const { interaction } = renderMap();
    act(() => interaction().zoomTo(2));
    expect(layer().style.willChange).toBe('');

    fireEvent.mouseDown(grid(), { button: 0, clientX: 200, clientY: 150 });
    expect(layer().style.willChange).toBe('');
    fireEvent.mouseMove(grid(), { buttons: 1, clientX: 230, clientY: 160 });
    expect(layer().style.willChange).toBe('transform');

    fireEvent.mouseUp(grid());
    expect(layer().style.transform).toBe('');
    expect(layer().style.willChange).toBe('');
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

    expect(movedOnScreen(interaction())).toEqual({ x: 40, y: 20 });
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
    function pointerEvent(
      type: string,
      pointerType = 'mouse',
      { pointerId = 7, isPrimary = true, button = 0 } = {},
    ): void {
      const ev = new MouseEvent(type, { bubbles: true, button });
      Object.defineProperties(ev, {
        pointerId: { value: pointerId },
        pointerType: { value: pointerType },
        isPrimary: { value: isPrimary },
      });
      fireEvent(grid(), ev);
    }
    const pointerDown = (pointerType: string): void =>
      pointerEvent('pointerdown', pointerType);
    // Pointer capture as the browser keeps it: set, queried, released.
    function withCaptureSpy(): jest.Mock {
      const captured = new Set<number>();
      const spy = jest.fn((id: number) => captured.add(id));
      const release = jest.fn((id: number) => captured.delete(id));
      Object.defineProperties(grid(), {
        setPointerCapture: { value: spy, configurable: true },
        hasPointerCapture: {
          value: (id: number) => captured.has(id),
          configurable: true,
        },
        releasePointerCapture: { value: release, configurable: true },
      });
      releaseSpy = release;
      return spy;
    }
    let releaseSpy: jest.Mock = jest.fn();
    // Press, then drag past the capture threshold: the pointer is captured.
    function capturedDrag(): void {
      pointerDown('mouse');
      fireEvent.mouseDown(grid(), { button: 0, clientX: 100, clientY: 100 });
      fireEvent.mouseMove(grid(), { buttons: 1, clientX: 130, clientY: 110 });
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

    it('keeps a captured drag when the pointer leaves the map; pointerup outside ends it', () => {
      const { interaction } = renderMap();
      act(() => interaction().zoomTo(2));
      withCaptureSpy();

      capturedDrag();
      // Off the map: a captured pointer still reports here; a leave
      // event (if one arrives) must not end the drag.
      fireEvent.mouseLeave(grid());
      fireEvent.mouseMove(grid(), { buttons: 1, clientX: 140, clientY: 120 });
      expect(interaction().pan).toEqual({ x: 0, y: 0 });
      expect(layer().style.transform).not.toBe('');

      fireEvent.mouseUp(grid());
      expect(movedOnScreen(interaction())).toEqual({ x: 40, y: 20 });
      expect(layer().style.transform).toBe('');
      expect(releaseSpy).toHaveBeenCalledWith(7);
    });

    it('an uncaptured drag still ends when the pointer leaves the map', () => {
      const { interaction } = renderMap();
      act(() => interaction().zoomTo(2));
      fireEvent.mouseDown(grid(), { button: 0, clientX: 100, clientY: 100 });
      fireEvent.mouseMove(grid(), { buttons: 1, clientX: 102, clientY: 100 });
      fireEvent.mouseLeave(grid());
      expect(movedOnScreen(interaction())).toEqual({ x: 2, y: 0 });
      fireEvent.mouseMove(grid(), { buttons: 1, clientX: 150, clientY: 100 });
      expect(movedOnScreen(interaction())).toEqual({ x: 2, y: 0 });
    });

    it.each(['pointercancel', 'lostpointercapture'])(
      '%s ends the drag, commits the camera and releases capture',
      (type) => {
        const { interaction } = renderMap();
        act(() => interaction().zoomTo(2));
        withCaptureSpy();

        capturedDrag();
        pointerEvent(type);

        expect(movedOnScreen(interaction())).toEqual({ x: 30, y: 10 });
        expect(layer().style.transform).toBe('');
        expect(grid().hasPointerCapture(7)).toBe(false);
        // No stuck drag: later moves (button state aside) do not pan.
        fireEvent.mouseMove(grid(), { buttons: 1, clientX: 200, clientY: 150 });
        expect(movedOnScreen(interaction())).toEqual({ x: 30, y: 10 });
        expect(layer().style.transform).toBe('');
        // The mouseup that may still follow is a no-op.
        fireEvent.mouseUp(grid());
        expect(movedOnScreen(interaction())).toEqual({ x: 30, y: 10 });
      },
    );

    it('a touch pointercancel leaves the touch gesture to the touch handlers', () => {
      const { interaction } = renderMap();
      act(() => interaction().zoomTo(2));
      fireEvent.touchStart(grid(), {
        touches: [{ clientX: 100, clientY: 100 }],
      });
      fireEvent.touchMove(grid(), {
        touches: [{ clientX: 120, clientY: 110 }],
      });
      pointerEvent('pointercancel', 'touch');
      expect(interaction().pan).toEqual({ x: 0, y: 0 });
      fireEvent.touchEnd(grid(), { touches: [] });
      expect(movedOnScreen(interaction())).toEqual({ x: 20, y: 10 });
    });

    it('a window blur ends the drag and commits it', () => {
      const { interaction } = renderMap();
      act(() => interaction().zoomTo(2));
      withCaptureSpy();

      capturedDrag();
      act(() => {
        window.dispatchEvent(new Event('blur'));
      });

      expect(movedOnScreen(interaction())).toEqual({ x: 30, y: 10 });
      expect(layer().style.transform).toBe('');
      expect(grid().hasPointerCapture(7)).toBe(false);
      fireEvent.mouseMove(grid(), { buttons: 1, clientX: 200, clientY: 150 });
      expect(movedOnScreen(interaction())).toEqual({ x: 30, y: 10 });
    });

    it('a move with no button held ends the drag (release missed)', () => {
      const { interaction } = renderMap();
      act(() => interaction().zoomTo(2));
      fireEvent.mouseDown(grid(), { button: 0, clientX: 100, clientY: 100 });
      fireEvent.mouseMove(grid(), { buttons: 1, clientX: 130, clientY: 110 });

      fireEvent.mouseMove(grid(), { buttons: 0, clientX: 180, clientY: 140 });

      expect(movedOnScreen(interaction())).toEqual({ x: 30, y: 10 });
      expect(layer().style.transform).toBe('');
      fireEvent.mouseMove(grid(), { buttons: 1, clientX: 200, clientY: 150 });
      expect(movedOnScreen(interaction())).toEqual({ x: 30, y: 10 });
    });

    it('a failed pointer capture (NotFoundError) leaves the drag working', () => {
      const { interaction } = renderMap();
      act(() => interaction().zoomTo(2));
      const capture = withCaptureSpy();
      capture.mockImplementation(() => {
        throw new DOMException('No active pointer', 'NotFoundError');
      });

      capturedDrag();
      fireEvent.mouseMove(grid(), { buttons: 1, clientX: 140, clientY: 120 });
      expect(layer().style.transform).not.toBe('');
      fireEvent.mouseUp(grid());

      expect(capture).toHaveBeenCalledTimes(1);
      expect(movedOnScreen(interaction())).toEqual({ x: 40, y: 20 });
      expect(releaseSpy).not.toHaveBeenCalled();
    });

    it('ignores a non-primary pointer and a non-pan button pressed mid-drag', () => {
      const { interaction } = renderMap();
      act(() => interaction().zoomTo(2));
      const capture = withCaptureSpy();

      pointerDown('mouse');
      fireEvent.mouseDown(grid(), { button: 0, clientX: 100, clientY: 100 });
      pointerEvent('pointerdown', 'pen', { pointerId: 9, isPrimary: false });
      pointerEvent('pointerdown', 'mouse', { pointerId: 11, button: 2 });
      fireEvent.mouseDown(grid(), { button: 1, clientX: 120, clientY: 120 });
      fireEvent.mouseMove(grid(), { buttons: 1, clientX: 130, clientY: 110 });
      fireEvent.mouseUp(grid());

      expect(capture).toHaveBeenCalledTimes(1);
      expect(capture).toHaveBeenCalledWith(7);
      // The second press did not re-anchor the drag.
      expect(movedOnScreen(interaction())).toEqual({ x: 30, y: 10 });
    });
  });

  describe('unmount', () => {
    beforeEach(() => jest.useFakeTimers());
    afterEach(() => jest.useRealTimers());

    it('mid-drag with a wheel commit pending leaves no timer, frame or listener', () => {
      const add = jest.spyOn(window, 'addEventListener');
      const remove = jest.spyOn(window, 'removeEventListener');
      try {
        const { interaction, unmount } = renderMap();
        act(() => interaction().zoomTo(2));
        fireEvent.mouseDown(grid(), { button: 0, clientX: 100, clientY: 100 });
        fireEvent.mouseMove(grid(), { buttons: 1, clientX: 130, clientY: 110 });
        // A centring ease (rAF) and a wheel tick (150 ms commit timer).
        act(() => interaction().centerOn({ q: 2, r: -1 }));
        wheelAt(200, 150);
        expect(jest.getTimerCount()).toBeGreaterThan(0);

        unmount();

        // Nothing left that could set state on the unmounted map.
        expect(jest.getTimerCount()).toBe(0);
        const blurAdds = add.mock.calls.filter(([t]) => t === 'blur');
        const blurRemoves = remove.mock.calls.filter(([t]) => t === 'blur');
        expect(blurAdds.length).toBeGreaterThan(0);
        expect(blurRemoves.map(([, l]) => l)).toEqual(
          blurAdds.map(([, l]) => l),
        );
      } finally {
        add.mockRestore();
        remove.mockRestore();
      }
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

    it('keeps the old picture until the draw of a camera beyond the overscan', () => {
      const { interaction } = renderMap();
      act(() => interaction().zoomTo(2));
      const before = grid().getAttribute('viewBox');
      const during = (move: () => void): string => {
        let transform = '';
        act(() => {
          move();
          transform = layer().style.transform;
        });
        return transform;
      };
      // Within the overscan the drawn board moves at once.
      expect(during(() => interaction().panBy(20, 0))).not.toBe('');
      // Further out it would leave part of the map empty.
      expect(during(() => interaction().panBy(300, 0))).toBe('');
      expect(grid().getAttribute('viewBox')).not.toBe(before);
      expect(interaction().pan.x).toBeCloseTo(320);
      expect(layer().style.transform).toBe('');
    });
  });

  describe('wheel', () => {
    beforeEach(() => jest.useFakeTimers());
    afterEach(() => jest.useRealTimers());

    it('scales the board per tick and commits the zoom when the ticks stop', () => {
      const { interaction } = renderMap();
      wheelAt(300, 100);
      wheelAt(300, 100);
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

    it('keeps the board point under the cursor fixed across a burst', () => {
      const { interaction } = renderMap();
      const cursor = { x: 300, y: 100 };
      const before = worldAt(interaction().transformedViewBox, cursor);

      for (let tick = 0; tick < 4; tick += 1) {
        wheelAt(cursor.x, cursor.y);
        // The layer is drawn untransformed at the viewport's top-left, so
        // the board point at the cursor stays there iff cursor maps to itself.
        const t = parseLayerTransform(layer().style.transform);
        expect(cursor.x * t.scale + t.x).toBeCloseTo(cursor.x, 6);
        expect(cursor.y * t.scale + t.y).toBeCloseTo(cursor.y, 6);
      }
      act(() => jest.advanceTimersByTime(WHEEL_COMMIT_DELAY_MS));

      expect(interaction().zoom).toBeCloseTo(1.1 ** 4, 6);
      const after = worldAt(interaction().transformedViewBox, cursor);
      expect(after.x).toBeCloseTo(before.x, 6);
      expect(after.y).toBeCloseTo(before.y, 6);
    });
  });

  // Imperative camera actions (zoomTo, centerOn, the map buttons, the
  // keyboard) while a wheel burst or a drag is still in flight.
  describe('camera actions during a gesture', () => {
    beforeEach(() => jest.useFakeTimers());
    afterEach(() => jest.useRealTimers());

    const settle = (): void => {
      act(() => jest.advanceTimersByTime(WHEEL_COMMIT_DELAY_MS));
    };

    it('zoomTo back to the committed camera mid-gesture clears the preview', () => {
      const { interaction } = renderMap();
      // A pinch moves only the live zoom; pan state is untouched.
      fireEvent.touchStart(grid(), {
        touches: [
          { clientX: 100, clientY: 100 },
          { clientX: 200, clientY: 100 },
        ],
      });
      fireEvent.touchMove(grid(), {
        touches: [
          { clientX: 100, clientY: 100 },
          { clientX: 250, clientY: 100 },
        ],
      });
      expect(layer().style.transform).not.toBe('');

      act(() => interaction().zoomTo(1));

      expect(layer().style.transform).toBe('');
      fireEvent.touchEnd(grid(), { touches: [] });
      expect(interaction().zoom).toBe(1);
      expect(layer().style.transform).toBe('');
    });

    it('Reset View right after a wheel tick stays reset', () => {
      const { interaction } = renderMap();
      wheelAt(300, 100);

      fireEvent.click(screen.getByTestId('reset-view-btn'));

      expect(interaction().zoom).toBe(1);
      expect(interaction().pan).toEqual({ x: 0, y: 0 });
      expect(layer().style.transform).toBe('');
      settle();
      expect(interaction().zoom).toBe(1);
      expect(interaction().pan).toEqual({ x: 0, y: 0 });
      expect(layer().style.transform).toBe('');
    });

    it("centerOn's low-zoom bump survives a pending wheel commit", () => {
      const { interaction } = renderMap();
      act(() => interaction().zoomTo(FOCUS_BUMP_ZOOM));
      for (let tick = 0; tick < 3; tick += 1) wheelAt(200, 150, 100);
      // Live zoom 0.8 * 0.9^3 = 0.58: below the focus minimum.
      expect(FOCUS_BUMP_ZOOM * 0.9 ** 3).toBeLessThan(FOCUS_MIN_ZOOM);

      act(() => interaction().centerOn({ q: 1, r: 0 }, { animate: false }));
      settle();

      expect(interaction().zoom).toBe(FOCUS_BUMP_ZOOM);
      expect(layer().style.transform).toBe('');
    });

    it('zoom in (keyboard and button) steps from the live zoom mid-burst', () => {
      const { interaction } = renderMap();
      wheelAt(200, 150);
      const { result } = renderHook(() => useCameraControls(interaction()));

      act(() => result.current.zoomIn());
      settle();
      expect(interaction().zoom).toBeCloseTo(1.1 * 1.1, 6);

      wheelAt(200, 150);
      fireEvent.click(screen.getByTestId('zoom-in-btn'));
      settle();
      expect(interaction().zoom).toBeCloseTo(1.1 * 1.1 * 1.1 * 1.2, 6);
      expect(layer().style.transform).toBe('');
    });

    it('a keyboard pan mid-drag moves the camera without a snap back', () => {
      const { interaction } = renderMap();
      act(() => interaction().zoomTo(1.5));
      fireEvent.mouseDown(grid(), { button: 0, clientX: 100, clientY: 100 });
      fireEvent.mouseMove(grid(), { buttons: 1, clientX: 130, clientY: 110 });

      act(() => interaction().panBy(20 / screenScale(interaction()), 0));
      expect(movedOnScreen(interaction())).toEqual({ x: 50, y: 10 });
      fireEvent.mouseMove(grid(), { buttons: 1, clientX: 140, clientY: 110 });
      fireEvent.mouseUp(grid());

      expect(movedOnScreen(interaction())).toEqual({ x: 60, y: 10 });
    });

    it('a drag holds a pending wheel commit until the drag ends', () => {
      const { interaction } = renderMap();
      act(() => interaction().zoomTo(1.5));
      wheelAt(200, 150);

      fireEvent.mouseDown(grid(), { button: 0, clientX: 100, clientY: 100 });
      fireEvent.mouseMove(grid(), { buttons: 1, clientX: 130, clientY: 110 });
      settle();
      // No commit (full board repaint) in the middle of the drag.
      expect(interaction().zoom).toBe(1.5);
      expect(layer().style.transform).not.toBe('');

      fireEvent.mouseUp(grid());
      expect(interaction().zoom).toBeCloseTo(1.65, 6);
      expect(layer().style.transform).toBe('');
    });

    it('a wheel tick mid-drag zooms about the cursor and the drag carries on from there', () => {
      // Reference: the same camera, committed, then the same wheel tick.
      const reference = renderMap();
      act(() => reference.interaction().zoomTo(1.5));
      const scale = screenScale(reference.interaction());
      act(() => reference.interaction().panBy(30 / scale, 10 / scale));
      wheelAt(130, 110);
      settle();
      const wheeled = reference.interaction().pan;
      reference.unmount();

      const { interaction } = renderMap();
      act(() => interaction().zoomTo(1.5));
      fireEvent.mouseDown(grid(), { button: 0, clientX: 100, clientY: 100 });
      fireEvent.mouseMove(grid(), { buttons: 1, clientX: 130, clientY: 110 });
      wheelAt(130, 110);
      settle();
      expect(interaction().zoom).toBe(1.5);
      fireEvent.mouseMove(grid(), { buttons: 1, clientX: 140, clientY: 110 });
      fireEvent.mouseUp(grid());

      expect(interaction().zoom).toBeCloseTo(1.65, 6);
      expect(interaction().pan.x).toBeCloseTo(wheeled.x + 10 / scale, 6);
      expect(interaction().pan.y).toBeCloseTo(wheeled.y, 6);
    });
  });
});

/** Screen px per unit of the pan in the 400x300 viewport, at any zoom. */
function screenScale({ transformedViewBox, zoom }: MapInteractionState) {
  const [, , width, height] = transformedViewBox.split(' ').map(Number);
  return Math.min(400 / width, 300 / height) / zoom;
}

/** How far the board has moved on the screen, in px. */
function movedOnScreen(state: MapInteractionState): { x: number; y: number } {
  const px = (pan: number) => Number((pan * screenScale(state)).toFixed(6));
  return { x: px(state.pan.x), y: px(state.pan.y) };
}

// The world point drawn at viewport point `p` for a 400x300 viewport
// showing `viewBox` (xMidYMid meet), as in toScreen above.
function worldAt(
  viewBox: string,
  p: { x: number; y: number },
): { x: number; y: number } {
  const [x, y, width, height] = viewBox.split(' ').map(Number);
  const k = Math.min(400 / width, 300 / height);
  return {
    x: (p.x - (400 - width * k) / 2) / k + x,
    y: (p.y - (300 - height * k) / 2) / k + y,
  };
}
