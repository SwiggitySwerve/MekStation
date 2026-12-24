import { act, fireEvent, render, screen } from '@testing-library/react';
import React from 'react';

import type { IStarmapDisplaySystem } from '../StarmapDisplay.model';

import { StarmapDisplay } from '../StarmapDisplay';

const SIZE = { width: 800, height: 600 };

const system = (
  id: string,
  x: number,
  y: number,
  population = 0,
): IStarmapDisplaySystem => ({
  id,
  name: id.toUpperCase(),
  position: { x, y },
  faction: 'House',
  color: '#0072bc',
  population,
});

const SYSTEMS = [
  system('home', 0, 0),
  system('near', 20, 0),
  system('far', 900, 900),
];

let size = { width: 0, height: 0 };
let resized: () => void = () => undefined;
let frames: FrameRequestCallback[] = [];
/** The names written since the last frame started. */
let names: string[] = [];
let scales: number[] = [];
/** Where the lines drawn since the last frame started end. */
let lineEnds: string[] = [];

function flushFrames(): void {
  act(() => {
    names = [];
    lineEnds = [];
    const due = frames;
    frames = [];
    for (const frame of due) frame(0);
  });
}

function fakeContext(): Partial<CanvasRenderingContext2D> {
  const nothing = (): void => undefined;
  return {
    arc: nothing,
    beginPath: nothing,
    closePath: nothing,
    fill: nothing,
    fillRect: nothing,
    fillText: (text: string) => void names.push(text),
    lineTo: (x: number, y: number) =>
      void lineEnds.push(`${Math.round(x)},${Math.round(y)}`),
    measureText: (text: string) =>
      ({ width: text.length * 7 }) as unknown as TextMetrics,
    moveTo: nothing,
    setLineDash: nothing,
    setTransform: (scale?: number | DOMMatrix2DInit) =>
      void scales.push(Number(scale)),
    stroke: nothing,
    strokeText: nothing,
  };
}

beforeEach(() => {
  size = { ...SIZE };
  frames = [];
  names = [];
  scales = [];
  jest
    .spyOn(HTMLElement.prototype, 'clientWidth', 'get')
    .mockImplementation(() => size.width);
  jest
    .spyOn(HTMLElement.prototype, 'clientHeight', 'get')
    .mockImplementation(() => size.height);
  jest
    .spyOn(HTMLCanvasElement.prototype, 'getContext')
    .mockImplementation(() => fakeContext() as never);
  jest.spyOn(window, 'requestAnimationFrame').mockImplementation((frame) => {
    frames.push(frame);
    return frames.length;
  });
  jest.spyOn(globalThis, 'ResizeObserver').mockImplementation((callback) => {
    const observer: ResizeObserver = {
      observe: () => undefined,
      unobserve: () => undefined,
      disconnect: () => undefined,
    };
    resized = () => callback([], observer);
    return observer;
  });
});

afterEach(() => {
  jest.restoreAllMocks();
  Object.defineProperty(window, 'devicePixelRatio', {
    configurable: true,
    value: 1,
  });
});

const canvas = (): HTMLCanvasElement =>
  screen.getByTestId<HTMLCanvasElement>('starmap-canvas');

/** Where the map draws `target`, from the view the canvas reports. */
function onScreen(target: IStarmapDisplaySystem): {
  clientX: number;
  clientY: number;
} {
  const [zoom, x, y] = (canvas().dataset.view ?? '').split(' ').map(Number);
  return {
    clientX: target.position.x * zoom + x,
    clientY: target.position.y * zoom + y,
  };
}

function pointer(
  type: string,
  at: { clientX: number; clientY: number },
  { id = 1, kind = 'mouse' }: { id?: number; kind?: string } = {},
): void {
  // jsdom has no PointerEvent constructor, so its fields are added by hand.
  const event = new MouseEvent(type, { ...at, bubbles: true, button: 0 });
  Object.assign(event, { pointerId: id, pointerType: kind });
  fireEvent(canvas(), event);
}

function openMap(props: Partial<React.ComponentProps<typeof StarmapDisplay>>) {
  const onSystemClick = jest.fn();
  render(
    <StarmapDisplay
      systems={SYSTEMS}
      currentSystem="home"
      selectedSystem="home"
      onSystemClick={onSystemClick}
      {...props}
    />,
  );
  flushFrames();
  return { onSystemClick };
}

describe('StarmapDisplay', () => {
  it('waits for a size before it draws, then fills it', () => {
    size = { width: 0, height: 0 };
    openMap({});
    expect(screen.queryByTestId('starmap-canvas')).not.toBeInTheDocument();

    size = { ...SIZE };
    act(() => resized());
    flushFrames();
    expect(canvas()).toHaveAttribute('width', '800');
    expect(canvas()).toHaveAttribute('height', '600');
  });

  it('draws one pixel for each pixel of a high-density screen', () => {
    Object.defineProperty(window, 'devicePixelRatio', {
      configurable: true,
      value: 2,
    });
    openMap({});
    expect(canvas()).toHaveAttribute('width', '1600');
    expect(canvas()).toHaveStyle({ width: '800px' });
    expect(scales).toContain(2);
  });

  it('opens on the current location and leaves out what is off the screen', () => {
    openMap({});
    expect(onScreen(SYSTEMS[0])).toEqual({ clientX: 400, clientY: 300 });
    expect(names).toEqual(expect.arrayContaining(['HOME', 'NEAR']));
    expect(names).not.toContain('FAR');
  });

  it('chooses the nearest system to a press, and none far from all', () => {
    const { onSystemClick } = openMap({});
    const { clientX, clientY } = onScreen(SYSTEMS[1]);
    pointer('pointerdown', { clientX: clientX + 6, clientY });
    pointer('pointerup', { clientX: clientX + 6, clientY });
    expect(onSystemClick.mock.calls).toEqual([['near']]);

    pointer('pointerdown', { clientX: 200, clientY: 100 });
    pointer('pointerup', { clientX: 200, clientY: 100 });
    expect(onSystemClick).toHaveBeenCalledTimes(1);
  });

  it('moves with a drag and chooses nothing, even when it ends on a system', () => {
    const { onSystemClick } = openMap({});
    const from = onScreen(SYSTEMS[0]);
    pointer('pointerdown', from);
    pointer('pointermove', { clientX: 460, clientY: 330 });
    pointer('pointerup', { clientX: 460, clientY: 330 });
    flushFrames();
    expect(onScreen(SYSTEMS[0])).toEqual({ clientX: 460, clientY: 330 });
    expect(onSystemClick).not.toHaveBeenCalled();
  });

  it('forgives a finger more than a mouse', () => {
    const { onSystemClick } = openMap({});
    const { clientX, clientY } = onScreen(SYSTEMS[1]);
    const touch = { kind: 'touch' };
    pointer('pointerdown', { clientX: clientX + 20, clientY }, touch);
    pointer('pointermove', { clientX: clientX + 14, clientY }, touch);
    pointer('pointerup', { clientX: clientX + 14, clientY }, touch);
    expect(onSystemClick.mock.calls).toEqual([['near']]);
  });

  it('zooms with two fingers around the point between them', () => {
    openMap({});
    pointer('pointerdown', { clientX: 350, clientY: 300 }, { id: 1 });
    pointer('pointerdown', { clientX: 450, clientY: 300 }, { id: 2 });
    pointer('pointermove', { clientX: 300, clientY: 300 }, { id: 1 });
    pointer('pointermove', { clientX: 500, clientY: 300 }, { id: 2 });
    flushFrames();
    const home = onScreen(SYSTEMS[0]);
    const near = onScreen(SYSTEMS[1]);
    expect(near.clientX - home.clientX).toBeCloseTo(20 * 3 * 2);
    expect(home.clientX).toBeCloseTo(400);
  });

  it('zooms with the wheel around the pointer', () => {
    openMap({});
    const before = onScreen(SYSTEMS[1]);
    fireEvent.wheel(canvas(), { ...before, deltaY: -200 });
    flushFrames();
    const after = onScreen(SYSTEMS[1]);
    expect(after.clientX).toBeCloseTo(before.clientX);
    expect(onScreen(SYSTEMS[0]).clientX).toBeLessThan(400);
  });

  it('moves and zooms with the keyboard', () => {
    openMap({});
    fireEvent.keyDown(canvas(), { key: 'ArrowRight' });
    flushFrames();
    expect(onScreen(SYSTEMS[0]).clientX).toBe(320);
    const status = screen.getByTestId('starmap-detail-status');
    const before = status.textContent;
    fireEvent.keyDown(canvas(), { key: '+' });
    expect(status.textContent).not.toBe(before);
    fireEvent.keyDown(canvas(), { key: 'Home' });
    flushFrames();
    expect(onScreen(SYSTEMS[0])).toEqual({ clientX: 400, clientY: 300 });
  });

  it('shows every system with Overview and comes back with Location', () => {
    openMap({});
    fireEvent.click(screen.getByTestId('overview-btn'));
    flushFrames();
    const far = onScreen(SYSTEMS[2]);
    expect(far.clientX).toBeLessThan(SIZE.width);
    expect(far.clientY).toBeLessThan(SIZE.height);
    fireEvent.click(screen.getByTestId('reset-view-btn'));
    flushFrames();
    expect(onScreen(SYSTEMS[0])).toEqual({ clientX: 400, clientY: 300 });
  });

  it('brings a destination chosen elsewhere onto the screen', () => {
    const { rerender } = render(
      <StarmapDisplay
        systems={SYSTEMS}
        currentSystem="home"
        selectedSystem="home"
      />,
    );
    flushFrames();
    rerender(
      <StarmapDisplay
        systems={SYSTEMS}
        currentSystem="home"
        selectedSystem="far"
      />,
    );
    flushFrames();
    expect(onScreen(SYSTEMS[2])).toEqual({ clientX: 400, clientY: 300 });
    expect(names).toContain('FAR');
  });

  it('shows the whole way to a destination that was off the screen', () => {
    const map = (selected: string, route?: { x: number; y: number }[]) => (
      <StarmapDisplay
        systems={SYSTEMS}
        currentSystem="home"
        selectedSystem={selected}
        route={route}
      />
    );
    const { rerender } = render(map('home'));
    flushFrames();
    rerender(
      map('far', [
        { x: 0, y: 0 },
        { x: 0, y: 900 },
        { x: 900, y: 900 },
      ]),
    );
    flushFrames();
    for (const end of [SYSTEMS[0], SYSTEMS[2]]) {
      const { clientX, clientY } = onScreen(end);
      expect(clientX).toBeGreaterThan(0);
      expect(clientX).toBeLessThan(SIZE.width);
      expect(clientY).toBeGreaterThan(0);
      expect(clientY).toBeLessThan(SIZE.height);
    }
  });

  it('draws a line to each system one jump from the selected one', () => {
    openMap({
      systems: [
        system('home', 0, 0),
        system('chosen', 40, 0),
        system('reached', 69, 0),
        system('too-far', 71, 5),
      ].map((shown) => ({ ...shown, isAbandoned: true })),
      selectedSystem: 'chosen',
      jumpRangeLy: 30,
    });
    // Home is in the middle at 3 pixels for each light-year.
    expect(lineEnds).toEqual([`${400 + 69 * 3},300`]);
  });

  it('leaves out a name that would cover a more important one', () => {
    openMap({
      systems: [
        system('home', 0, 0),
        system('small', 50, 50, 1_000),
        system('capital', 51, 51, 5_000_000_000),
      ],
    });
    expect(names).toContain('CAPITAL');
    expect(names).not.toContain('SMALL');
  });

  it('names a capital before a more populous system', () => {
    render(
      <StarmapDisplay
        systems={[
          system('home', 0, 0),
          system('crowded', 20, 0, 9_000),
          { ...system('capital', 21, 0, 10), isCapital: true },
        ]}
        currentSystem="home"
      />,
    );
    flushFrames();
    expect(names).toContain('CAPITAL');
    expect(names).not.toContain('CROWDED');
  });

  it('draws the system under the mouse with its name', () => {
    openMap({
      systems: [
        system('home', 0, 0),
        system('small', 50, 50, 1_000),
        system('capital', 54, 50, 5_000_000_000),
      ],
    });
    pointer('pointermove', onScreen(system('small', 50, 50)));
    flushFrames();
    expect(names).toContain('SMALL');
  });
});
