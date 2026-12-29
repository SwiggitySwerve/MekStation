import { act, renderHook } from '@testing-library/react';

import { useMapControlInsets } from '../useMapInteraction.controlInsets';

it.each([false, true])(
  'fits Shot Details over the 320px wheel and restores the wheel on close (space reserved: %s)',
  (reserved) => {
    const battle = document.createElement('div');
    battle.dataset.battleRoot = 'compact';
    battle.dataset.phoneBattle = 'true';
    battle.dataset.shooting = 'true';
    battle.dataset.longTurnList = 'true';
    battle.innerHTML =
      '<main><div></div><span data-map-fit-inset="wheel"></span><i data-map-fit-inset></i></main>';
    const cameraLayerRef = { current: battle.querySelector('div')! };
    const viewport = { width: 320, height: 568, left: 0, top: 0 };
    const wheel = battle.querySelector('span')!;
    wheel.getBoundingClientRect = () =>
      battle.dataset.panel
        ? new DOMRect(124, 343, 192, 221)
        : new DOMRect(124, 345, 192, 141);
    battle.querySelector('i')!.getBoundingClientRect = () =>
      reserved ? new DOMRect(154, 250, 162, 264) : new DOMRect();
    const { result, rerender } = renderHook(() =>
      useMapControlInsets(
        {
          cameraLayerRef,
          viewportRect: () => viewport,
          viewportSize: viewport,
        },
        true,
        {
          trackControls: true,
          fitActivation: 'marauder/phone',
          holdFitInsets: !!battle.dataset.panel,
        },
      ),
    );
    const initial = result.current.insetsForFit(viewport);
    expect(initial).toHaveLength(2);
    expect(initial[0]).toEqual({ x: 124, y: 345, width: 192, height: 141 });
    const sheet = battle.appendChild(document.createElement('section'));
    battle.dataset.panel = 'volley';
    sheet.dataset.battlePanel = 'volley';
    sheet.getBoundingClientRect = () => new DOMRect(154, 303, 162, 207);
    rerender();
    const details = { x: 154, y: 303, width: 162, height: 207 };
    expect(result.current.controlInsets).toContainEqual({
      ...details,
      window: true,
    });
    const opened = result.current.insetsForFit(viewport);
    if (reserved) expect(opened).toBe(initial);
    else expect(opened).toContainEqual(expect.objectContaining(details));
    rerender();
    expect(result.current.fitInsets()).toBe(opened);
    sheet.remove();
    delete battle.dataset.panel;
    rerender();
    expect(result.current.fitInsets()).toEqual(initial);
  },
);

it('fits an open Strafe dialog outside the map during a volley and releases it on close', async () => {
  const battle = document.createElement('div');
  battle.dataset.battleRoot = 'compact';
  battle.dataset.phoneBattle = 'true';
  battle.dataset.shooting = 'true';
  battle.innerHTML = '<main><div></div></main>';
  const dialog = document.createElement('dialog');
  dialog.dataset.testid = 'strafe-dialog';
  dialog.open = true;
  document.body.append(dialog);
  const viewport = { width: 320, height: 480, left: 6, top: 20 };
  const cameraLayerRef = { current: battle.querySelector('div')! };
  const viewportRect = () => viewport;
  const expected = { x: 108, y: 286, width: 204, height: 134 };
  dialog.getBoundingClientRect = () => new DOMRect(114, 306, 204, 134);
  try {
    const { result } = renderHook(() =>
      useMapControlInsets(
        { cameraLayerRef, viewportRect, viewportSize: viewport },
        true,
        { trackControls: true, fitActivation: 'stuka/phone' },
      ),
    );
    // Another battle's native dialog does not affect this map.
    expect(result.current.fitInsets()).toEqual([]);
    await act(async () => {
      battle.dataset.airOrderOpen = 'true';
    });
    expect(result.current.fitInsets()).toEqual([
      expect.objectContaining(expected),
    ]);
    expect(result.current.insetsForFit(viewport)).toEqual(
      result.current.fitInsets(),
    );
    expect(result.current.controlInsets).toEqual([
      { ...expected, window: true },
    ]);
    await act(async () => {
      delete battle.dataset.airOrderOpen;
    });
    expect(result.current.fitInsets()).toEqual([]);
    expect(result.current.controlInsets).toEqual([]);
    dialog.dataset.testid = 'bomb-dialog';
    await act(async () => {
      battle.dataset.airOrderOpen = 'true';
    });
    expect(result.current.fitInsets()).toEqual([]);
  } finally {
    dialog.remove();
  }
});

it.each([
  [1440, 900, 1096, 154, 336, 684],
  [390, 844, 101, 558, 281, 224],
  [320, 568, 84, 376, 232, 134],
  [568, 320, 328, 124, 232, 134],
])(
  'reserves the melee drawer before opening and holds the camera through the preview at %i by %i',
  (width, height, x, y, w, h) => {
    const battle = document.createElement('div');
    battle.dataset.battleRoot = width > 600 ? 'desktop' : 'compact';
    battle.innerHTML =
      '<main><div></div><button data-map-fit-inset></button></main><span data-melee-frame aria-hidden="true"></span>';
    const cameraLayerRef = { current: battle.querySelector('div')! };
    const button = battle.querySelector('button')!;
    let buttons = 44;
    button.getBoundingClientRect = () =>
      new DOMRect(width - buttons - 8, height - 52, buttons, 44);
    const reserve = battle.querySelector('span')!;
    reserve.getBoundingClientRect = () => new DOMRect(x, y, w, h);
    const viewport = { width, height, left: 0, top: 0 };
    const { result, rerender } = renderHook(() =>
      useMapControlInsets(
        {
          cameraLayerRef,
          viewportRect: () => viewport,
          viewportSize: viewport,
        },
        true,
        { trackControls: true, holdFitInsets: !!battle.dataset.panel },
      ),
    );
    const initial = result.current.fitInsets();
    expect(initial).toContainEqual({ x, y, width: w, height: h });
    battle.dataset.panel = 'orders';
    const sheet = battle.appendChild(document.createElement('section'));
    sheet.dataset.battlePanel = 'orders';
    sheet.innerHTML = '<div data-testid="physical-attack-panel"></div>';
    for (const extent of [44, h, 110, h]) {
      buttons = extent === 110 ? 90 : 44;
      sheet.getBoundingClientRect = () =>
        new DOMRect(x, y + h - extent, w, extent);
      rerender();
      expect(result.current.fitInsets()).toBe(initial);
      expect(result.current.insetsForFit(viewport)).toBe(initial);
      expect(result.current.controlInsets).toContainEqual({
        x,
        y: y + h - extent,
        width: w,
        height: extent,
        window: true,
      });
    }
    sheet.remove();
    delete battle.dataset.panel;
    rerender();
    expect(result.current.fitInsets()).toBe(initial);
    reserve.remove();
    rerender();
    expect(result.current.fitInsets()).toHaveLength(1);
  },
);

it('holds framing as target and price widths change but keeps labels clear of the current tools', () => {
  const root = document.createElement('div');
  const cameraLayerRef = { current: document.createElement('div') };
  const button = document.createElement('button');
  button.dataset.mapFitInset = '';
  root.append(cameraLayerRef.current, button);
  let width = 90;
  button.getBoundingClientRect = () =>
    ({ left: 0, top: 0, width, height: 170 }) as DOMRect;
  const portrait = { width: 390, height: 844, left: 0, top: 0 };
  const landscape = { ...portrait, width: 844, height: 390 };
  const { result, rerender } = renderHook(
    ({ rect, key }: { rect: typeof portrait; key?: string }) =>
      useMapControlInsets(
        { cameraLayerRef, viewportRect: () => rect, viewportSize: rect },
        true,
        { trackControls: true, fitActivation: key },
      ),
    {
      initialProps: { rect: portrait, key: 'actor1' } as {
        rect: typeof portrait;
        key?: string;
      },
    },
  );
  const original = result.current.fitInsets();
  expect(original?.[0].width).toBe(90);
  width = 110;
  rerender({ rect: portrait, key: 'actor1' });
  expect(result.current.controlInsets?.[0].width).toBe(110);
  expect(result.current.fitInsets()).toBe(original);
  expect(result.current.insetsForFit(portrait)).toBe(original);
  rerender({ rect: landscape, key: 'actor1' });
  expect(result.current.fitInsets()?.[0].width).toBe(110);
  width = 80;
  rerender({ rect: landscape, key: 'actor2' });
  expect(result.current.fitInsets()?.[0].width).toBe(80);
  width = 65;
  rerender({ rect: landscape });
  expect(result.current.fitInsets()?.[0].width).toBe(65);
});

it('holds the map for an open tool only while the viewport stays the same size', () => {
  const root = document.createElement('div');
  const cameraLayerRef = { current: document.createElement('div') };
  const button = document.createElement('button');
  button.dataset.mapFitInset = '';
  root.append(cameraLayerRef.current, button);
  let top = 516;
  button.getBoundingClientRect = () =>
    ({ left: 112, top, width: 90, height: 44 }) as DOMRect;
  const portrait = { width: 320, height: 568, left: 0, top: 0 };
  const landscape = { ...portrait, width: 480, height: 320 };
  const { result, rerender } = renderHook(
    ({ rect, open }) =>
      useMapControlInsets(
        { cameraLayerRef, viewportRect: () => rect, viewportSize: rect },
        true,
        { trackControls: true, holdFitInsets: open },
      ),
    { initialProps: { rect: portrait, open: false } },
  );
  const start = result.current.fitInsets();
  expect(start?.[0].y).toBe(516);
  top = 470;
  rerender({ rect: portrait, open: true });
  expect(result.current.fitInsets()).toBe(start);
  expect(result.current.controlInsets?.[0].y).toBe(470);
  top = 268;
  // A synchronous fit can run before the ResizeObserver notification.
  expect(result.current.insetsForFit(landscape)[0].y).toBe(268);
  rerender({ rect: landscape, open: true });
  const turned = result.current.fitInsets();
  expect(turned?.[0].y).toBe(268);
  top = 222;
  rerender({ rect: landscape, open: true });
  expect(result.current.fitInsets()).toBe(turned);
  rerender({ rect: landscape, open: false });
  expect(result.current.fitInsets()?.[0].y).toBe(222);
});

it.each([false, true])(
  'keeps the map still for an inbox badge and refits after GM selection (through menu: %s)',
  (throughMenu) => {
    let holdFitInsets = false;
    const root = document.createElement('div');
    root.dataset.battleRoot = 'compact';
    const cameraLayerRef = {
      current: root.appendChild(document.createElement('div')),
    };
    const button = root.appendChild(document.createElement('button'));
    button.dataset.mapFitInset = '';
    let width = 44;
    button.getBoundingClientRect = () => new DOMRect(8, 268, width, 44);
    const viewport = { width: 568, height: 320, left: 0, top: 0 };
    const { result, rerender } = renderHook(() =>
      useMapControlInsets(
        {
          cameraLayerRef,
          viewportRect: () => viewport,
          viewportSize: viewport,
        },
        true,
        { trackControls: true, holdFitInsets },
      ),
    );
    const rest = result.current.fitInsets();
    button.dataset.messageToggle = '';
    width = 88;
    rerender();
    expect(result.current.controlInsets?.[0].width).toBe(88);
    expect(result.current.fitInsets()).toBe(rest);
    // A finished match must refit after Match Details closes even if
    // an inbox badge was present before the result arrived.
    root.dataset.finished = '';
    width = 144;
    rerender();
    expect(result.current.fitInsets()?.[0].width).toBe(144);
    delete root.dataset.finished;
    delete button.dataset.messageToggle;
    root.dataset.panel = 'orders';
    const gm = root.appendChild(document.createElement('section'));
    gm.dataset.battlePanel = 'orders';
    gm.dataset.gmTools = '';
    gm.getBoundingClientRect = () => new DOMRect(304, 125, 256, 133);
    width = 44;
    rerender();
    const opened = result.current.fitInsets();
    expect(opened).not.toBe(rest);
    width = 120;
    rerender();
    expect(result.current.controlInsets?.[0].width).toBe(120);
    expect(result.current.fitInsets()).toBe(opened);
    button.dataset.messageToggle = '';
    rerender();
    gm.remove();
    if (throughMenu) {
      root.dataset.panel = 'menu';
      holdFitInsets = true;
      rerender();
      expect(result.current.fitInsets()).toBe(opened);
      holdFitInsets = false;
    }
    delete root.dataset.panel;
    rerender();
    expect(result.current.fitInsets()).toEqual([
      { x: 8, y: 268, width: 120, height: 44 },
    ]);
  },
);
