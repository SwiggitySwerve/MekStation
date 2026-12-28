import { renderHook } from '@testing-library/react';

import { useMapControlInsets } from '../useMapInteraction.controlInsets';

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
