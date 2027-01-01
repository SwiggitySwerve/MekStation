/**
 * On a large board only the hexes the map can show are drawn. These cases
 * hold what must not change for that: no gap while the camera moves, unless it
 * jumps, no high ground cut off at the edge, and no hex taken from under a
 * pointer.
 */
import {
  act,
  fireEvent,
  render,
  renderHook,
  screen,
} from '@testing-library/react';
import React from 'react';

import type { IHexCoordinate, IHexTerrain, IUnitToken } from '@/types/gameplay';

import {
  boardHexes,
  type IBoardSize,
  hexagonOf,
} from '@/utils/gameplay/boardShape';
import { coordToKey, hexDistance } from '@/utils/gameplay/hexMath';
import { RECTANGLE_SIZES } from '@/utils/gameplay/mapRadii';

import type { MapInteractionState } from '../useMapInteraction';

import { HEX_REACH, HEXES_AT_ONCE, useHexesInView } from '../hexesInView';
import { HexMapDisplay } from '../HexMapDisplay';
import { hexToPixel } from '../renderHelpers';
import { createTabletopProjection } from '../tabletopProjection';
import { makeMapToken } from './mapTokens.test-helpers';
import { stubSizerFromMount } from './mapViewport.test-helpers';

/** Larger than any board that is always drawn whole. */
const RADIUS = 20;
const BOARD = boardHexes(hexagonOf(RADIUS));
const NO_TOKENS: readonly IUnitToken[] = [];
const SIZE = { width: 390, height: 700 };

let interaction: MapInteractionState;
let box = SIZE;
beforeEach(() => {
  box = SIZE;
  stubSizerFromMount(() => box);
});
afterEach(() => jest.restoreAllMocks());

type MapProps = React.ComponentProps<typeof HexMapDisplay>;
function openMap(props: Partial<MapProps> = {}) {
  const ready = (next: MapInteractionState) => {
    interaction = next;
  };
  return render(
    <HexMapDisplay
      mapId="hexes-in-view"
      size={hexagonOf(RADIUS)}
      tokens={[]}
      selectedHex={null}
      projectionMode="tabletop"
      onInteractionReady={ready}
      {...props}
    />,
  );
}

/** A hill of ten levels round `top`, one level for each hex. */
function openHill(top: IHexCoordinate) {
  return openGround((hex) => Math.max(0, 10 - hexDistance(hex, top)));
}

/** The board with these levels, close up. */
function openGround(level: (hex: IHexCoordinate) => number) {
  const hexTerrain = BOARD.map(
    (coordinate): IHexTerrain => ({
      coordinate,
      elevation: level(coordinate),
      features: [],
    }),
  );
  openMap({ hexTerrain });
  zoom(6);
  const lookup = new Map(hexTerrain.map((t) => [coordToKey(t.coordinate), t]));
  return { projection: createTabletopProjection(BOARD, lookup, 0) };
}

const drawn = () =>
  Array.from(
    document.querySelectorAll(
      '[data-testid="hex-grid"] g[data-hex][data-elevation]',
    ),
    (cell) => cell.getAttribute('data-hex')!,
  );
const isDrawn = (hex: IHexCoordinate) =>
  screen.queryByTestId(`hex-${hex.q}-${hex.r}`) !== null;
const view = () => {
  const [x, y, width, height] = screen
    .getByTestId('hex-grid')
    .getAttribute('viewBox')!
    .split(' ')
    .map(Number);
  return { x, y, width, height };
};
const zoom = (to: number) => act(() => interaction.setZoom(to));
/** Puts a projected point at the middle of the map. */
const lookAt = (x: number, y: number) =>
  act(() =>
    interaction.setPan({ x: -x * interaction.zoom, y: -y * interaction.zoom }),
  );

/** Hexes whose flat top reaches into what the svg shows now. */
function topsInView() {
  const projection = createTabletopProjection(
    BOARD,
    new Map(),
    interaction.isometricRotationStep,
  );
  const flat = interaction.projectionMode === 'topDown';
  const { x, y, width, height } = view();
  return BOARD.filter((hex) => {
    const at = flat ? hexToPixel(hex) : projection.screen(hex);
    return (
      at.x + 40 > x &&
      at.x - 40 < x + width &&
      at.y + 30 > y &&
      at.y - 30 < y + height
    );
  }).map(coordToKey);
}

describe('the hexes the map draws', () => {
  it('are only those in view, in the order of the whole board', () => {
    openMap();
    const all = drawn();
    expect(all).toHaveLength(BOARD.length);
    zoom(6);
    const some = drawn();
    expect(some.length).toBeLessThan(BOARD.length / 2);
    expect(some).toEqual(expect.arrayContaining(topsInView()));
    expect(some).toEqual(all.filter((key) => some.includes(key)));
  });

  it('follow the camera in the draw that moves it', () => {
    openMap();
    zoom(6);
    const edge = { q: 12, r: 0 };
    expect(isDrawn(edge)).toBe(false);
    act(() => interaction.centerOn(edge, { animate: false }));
    expect(isDrawn(edge)).toBe(true);
    expect(drawn()).toEqual(expect.arrayContaining(topsInView()));
    expect(isDrawn({ q: -12, r: 0 })).toBe(false);
    act(() => interaction.rotateIsometricLeft());
    expect(drawn()).toEqual(expect.arrayContaining(topsInView()));
  });

  describe('after a jump to far more of the board', () => {
    let frames: Map<number, FrameRequestCallback>;
    const nextFrame = () =>
      act(() => {
        const due = Array.from(frames.values());
        frames.clear();
        due.forEach((run) => run(0));
      });
    beforeEach(() => {
      frames = new Map();
      let id = 0;
      jest.spyOn(window, 'requestAnimationFrame').mockImplementation((run) => {
        frames.set((id += 1), run);
        return id;
      });
      jest
        .spyOn(window, 'cancelAnimationFrame')
        .mockImplementation((frame) => void frames.delete(frame));
    });
    /** How many hexes each draw has, up to the first that has them all. */
    function countsUpTo(all: readonly string[]) {
      const counts = [drawn().length];
      for (let n = 0; n < 40 && drawn().length < all.length; n += 1) {
        nextFrame();
        // A nearer hex covers the one behind it, whenever it came.
        const now = new Set(drawn());
        expect(drawn()).toEqual(all.filter((key) => now.has(key)));
        if (drawn().length !== counts.at(-1)) counts.push(drawn().length);
      }
      expect(drawn()).toEqual(all);
      return counts;
    }

    it('come in parts, and none in the draw that moves the camera', () => {
      openMap();
      const all = drawn();
      zoom(3);
      const near = drawn();
      expect(near.length).toBeGreaterThan(HEXES_AT_ONCE);
      act(() => interaction.resetView());
      expect(drawn()).toEqual(near);
      // The first frame only shows what was drawn.
      nextFrame();
      expect(drawn()).toEqual(near);
      const counts = countsUpTo(all);
      const steps = counts.slice(1).map((count, n) => count - counts[n]!);
      expect(Math.max(...steps)).toBeLessThanOrEqual(HEXES_AT_ONCE);
      expect(steps).toHaveLength(
        Math.ceil((all.length - near.length) / HEXES_AT_ONCE),
      );
    });

    it('start at the middle at once where little else is on the map', () => {
      openMap();
      const all = drawn();
      zoom(9);
      const near = drawn();
      expect(near.length).toBeLessThan(HEXES_AT_ONCE);
      act(() => interaction.resetView());
      expect(drawn()).toEqual(expect.arrayContaining(near));
      expect(drawn()).toHaveLength(near.length + HEXES_AT_ONCE);
      expect(isDrawn({ q: 0, r: RADIUS })).toBe(false);
      countsUpTo(all);
    });

    it('start at the middle of the view, wherever on the board that is', () => {
      openMap();
      zoom(9);
      const at = createTabletopProjection(
        BOARD,
        new Map(),
        interaction.isometricRotationStep,
      );
      const corner = at.screen({ q: 14, r: 0 });
      lookAt(corner.x, corner.y);
      const near = new Set(drawn());
      act(() => {
        interaction.setZoom(2.5);
        interaction.setPan({ x: -corner.x * 2.5, y: -corner.y * 2.5 });
      });
      const { x, y, width, height } = view();
      const away = (key: string) => {
        const hex = BOARD.find((each) => coordToKey(each) === key)!;
        const { x: left, y: top } = at.screen(hex);
        return Math.hypot(left - x - width / 2, top - y - height / 2);
      };
      const first = drawn().filter((key) => !near.has(key));
      expect(first).toHaveLength(HEXES_AT_ONCE);
      const there = new Set(drawn());
      const waiting = topsInView().filter((key) => !there.has(key));
      expect(waiting.length).toBeGreaterThan(0);
      expect(Math.max(...first.map(away))).toBeLessThanOrEqual(
        Math.min(...waiting.map(away)) + 0.001,
      );
    });

    it('are there at once where the viewer places a unit, and around it', () => {
      openMap({
        tokens: [
          makeMapToken({ unitId: 'seen', position: { q: 19, r: 0 } }),
          makeMapToken({
            unitId: 'gone',
            position: { q: -19, r: 0 },
            fogStatus: 'lastKnown',
            lastKnownPosition: { q: 19, r: -19 },
          }),
        ],
      });
      zoom(3);
      act(() => interaction.setPan({ x: 0, y: 0 }));
      const ground = [
        { q: 19, r: 0 },
        { q: 19, r: -19 },
      ].flatMap((hex) => BOARD.filter((other) => hexDistance(hex, other) <= 1));
      expect(ground.some(isDrawn)).toBe(false);
      const near = drawn().length;
      // As far out as the map goes; a reset would go to the units.
      zoom(0.01);
      expect(ground.filter((hex) => !isDrawn(hex))).toEqual([]);
      // No more than that, and nothing tells where the lost one went.
      expect(drawn()).toHaveLength(near + ground.length);
      expect(isDrawn({ q: -19, r: 0 })).toBe(false);
    });

    it('wait again at the next jump', () => {
      openMap();
      const all = drawn();
      zoom(3);
      act(() => interaction.resetView());
      countsUpTo(all);
      zoom(3);
      const near = drawn();
      act(() => interaction.resetView());
      expect(drawn()).toEqual(near);
    });

    it.each([0, 1])('stop coming when the map closes after %i frames', (n) => {
      const { unmount } = openMap();
      zoom(3);
      act(() => interaction.resetView());
      if (n) nextFrame();
      unmount();
      expect(frames.size).toBe(0);
    });

    it('are all there in the draw of a pan, however far it goes', () => {
      openMap();
      zoom(3);
      lookAt(-500, 0);
      const before = new Set(drawn());
      lookAt(500, 0);
      const fresh = drawn().filter((key) => !before.has(key));
      expect(fresh.length).toBeGreaterThan(HEXES_AT_ONCE);
      expect(drawn()).toEqual(expect.arrayContaining(topsInView()));
    });

    it('keep coming while the camera moves on', () => {
      openMap();
      const all = drawn();
      zoom(3);
      act(() => interaction.resetView());
      for (let n = 0; n < 12; n += 1) {
        act(() => interaction.panBy(n % 2 ? 9 : -9, 0));
        nextFrame();
      }
      expect(drawn()).toEqual(all);
    });
  });

  it.each([
    ['tabletop', -60, 0],
    ['tabletop', 0, -60],
    ['topDown', -60, 0],
    ['topDown', 0, -60],
  ] as const)('are all there at every step of a %s drag by %i, %i', (...to) => {
    const [projectionMode, right, down] = to;
    openMap({ projectionMode });
    zoom(6);
    // Far from the middle, where the two views place a hex far apart.
    act(() => interaction.centerOn({ q: 0, r: -12 }, { animate: false }));
    const grid = screen.getByTestId('hex-grid');
    const before = new Set(drawn());
    fireEvent.mouseDown(grid, { button: 0, clientX: 300, clientY: 300 });
    for (let step = 1; step <= 12; step += 1) {
      fireEvent.mouseMove(grid, {
        buttons: 1,
        clientX: 300 + step * right,
        clientY: 300 + step * down,
      });
      expect(drawn()).toEqual(expect.arrayContaining(topsInView()));
    }
    fireEvent.mouseUp(grid);
    expect(drawn().some((key) => !before.has(key))).toBe(true);
  });

  it('keep a hilltop whose own ground is below the view', () => {
    const top = { q: 0, r: 6 };
    const { projection } = openHill(top);
    const at = projection.screen(top);
    // The view ends just under the summit, far above the ground it stands on.
    lookAt(at.x, at.y - view().height / 2);
    const bottom = view().y + view().height;
    expect(at.y + projection.lift(top)).toBeGreaterThan(bottom + HEX_REACH);
    expect(isDrawn(top)).toBe(true);
  });

  it('keep a cliff at the board edge whose top is above the view', () => {
    const top = { q: 0, r: RADIUS };
    const { projection } = openHill(top);
    const at = projection.screen(top);
    const foot = at.y + projection.lift(top);
    lookAt(at.x, foot + view().height / 2 - 10);
    expect(view().y).toBeGreaterThan(at.y + HEX_REACH);
    expect(isDrawn(top)).toBe(true);
  });

  it('keep a board edge whose wall goes down to low ground elsewhere', () => {
    const edge = { q: 0, r: RADIUS };
    const pit = { q: 0, r: -RADIUS };
    // A slope of one level for each hex: steeper ground is drawn flatter.
    const { projection } = openGround((hex) =>
      Math.min(0, hexDistance(hex, pit) - 10),
    );
    const at = projection.screen(edge);
    const foot = at.y - projection.lift(pit);
    lookAt(at.x, foot + view().height / 2 - 10);
    expect(view().y).toBeGreaterThan(at.y + HEX_REACH);
    expect(isDrawn(edge)).toBe(true);
  });

  it('are the same list while the same hexes are in view', () => {
    openMap();
    zoom(6);
    const { result, rerender } = renderHook(
      ({ hover }: { hover: IHexCoordinate | null }) =>
        useHexesInView(BOARD, interaction, hover, NO_TOKENS, false),
      { initialProps: { hover: null as IHexCoordinate | null } },
    );
    const first = result.current;
    rerender({ hover: { q: 0, r: 0 } });
    expect(result.current).toBe(first);
    rerender({ hover: { q: 17, r: 0 } });
    expect(result.current).toHaveLength(first.length + 1);
  });

  it('are all of a board of up to 919 hexes, and all before the map has a size', () => {
    const { unmount } = openMap({ size: hexagonOf(17) });
    zoom(6);
    expect(drawn()).toHaveLength(919);
    unmount();
    box = { width: 0, height: 0 };
    openMap();
    zoom(6);
    expect(drawn()).toHaveLength(BOARD.length);
  });
});

describe.each([
  ['a phone', { width: 390, height: 700 }],
  ['a desktop', { width: 1440, height: 800 }],
])('the zoom of a great map on %s', (_, screenSize) => {
  const open = (size: IBoardSize) => {
    box = screenSize;
    return openMap({ size });
  };
  const scale = () =>
    Math.min(
      screenSize.width / interaction.viewBox.width,
      screenSize.height / interaction.viewBox.height,
    ) * interaction.zoom;

  it.each([
    ['greatLong', 'long'],
    ['greatWide', 'wide'],
  ] as const)(
    'goes as near on %s as on %s, and out to the whole board',
    (name, smaller) => {
      const first = open(RECTANGLE_SIZES[smaller]);
      act(() => interaction.zoomTo(100));
      const nearest = scale();
      first.unmount();

      open(RECTANGLE_SIZES[name]);
      act(() => interaction.zoomTo(100));
      expect(scale()).toBeGreaterThanOrEqual(nearest * 0.999);
      zoom(1);
      act(() => interaction.setPan({ x: 0, y: 0 }));
      const { x, y, width, height } = interaction.viewBox;
      const projection = createTabletopProjection(
        boardHexes(RECTANGLE_SIZES[name]),
        new Map(),
        interaction.isometricRotationStep,
      );
      const outside = boardHexes(RECTANGLE_SIZES[name]).filter((hex) => {
        const at = projection.screen(hex);
        return at.x < x || at.x > x + width || at.y < y || at.y > y + height;
      });
      expect(outside).toEqual([]);
    },
  );
});

describe('a hex the pointer is on', () => {
  const start = { q: 0, r: 0 };
  const away = () => {
    const { x, y } = hexToPixel({ q: 14, r: 0 });
    lookAt(x, y);
  };

  it('stays while hovered, so that leaving it ends the hover', () => {
    const onHexHover = jest.fn();
    openMap({ onHexHover });
    zoom(6);
    const cell = screen.getByTestId('hex-0-0');
    fireEvent.mouseEnter(cell);
    away();
    expect(cell).toBeInTheDocument();
    fireEvent.mouseLeave(cell);
    expect(onHexHover).toHaveBeenLastCalledWith(null);
    expect(isDrawn(start)).toBe(false);
  });

  it('stays under a finger that pans, or the pan would stop', () => {
    openMap();
    zoom(6);
    const cell = screen.getByTestId('hex-0-0');
    const touch = (clientX: number) => ({
      touches: [{ clientX, clientY: 300, target: cell }],
    });
    fireEvent.touchStart(cell, touch(380));
    for (let x = 320; x > -2000; x -= 60) fireEvent.touchMove(cell, touch(x));
    expect(cell).toBeInTheDocument();
    expect(isDrawn({ q: 1, r: 0 })).toBe(false);
  });

  it.each(['touchEnd', 'touchCancel'] as const)(
    'stays under either of two fingers until %s',
    (end) => {
      openMap();
      zoom(6);
      const second = { q: 1, r: 1 };
      const cells = ['hex-0-0', 'hex-1-1'].map((id) => screen.getByTestId(id));
      const touches = cells.map((target, n) => ({
        clientX: 100 + n * 100,
        clientY: 300,
        target,
      }));
      fireEvent.touchStart(cells[0]!, { touches: touches.slice(0, 1) });
      fireEvent.touchStart(cells[1]!, { touches });
      away();
      expect([isDrawn(start), isDrawn(second)]).toEqual([true, true]);
      fireEvent[end](cells[0]!, { touches: [] });
      act(() => interaction.panBy(-60, 0));
      expect([isDrawn(start), isDrawn(second)]).toEqual([false, false]);
    },
  );
});
