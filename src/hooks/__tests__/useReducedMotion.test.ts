import { act, renderHook } from '@testing-library/react';
import { createElement } from 'react';
import { hydrateRoot } from 'react-dom/client';
import { renderToString } from 'react-dom/server';

import {
  getPrefersReducedMotion,
  REDUCED_MOTION_QUERY,
  usePrefersReducedMotion,
} from '@/hooks/useReducedMotion';
import { useAccessibilityStore } from '@/stores/useAccessibilityStore';
import { useAppearanceStore } from '@/stores/useAppearanceStore';

describe('getPrefersReducedMotion', () => {
  it('reads the reduced-motion media query', () => {
    const mediaQueryList: MediaQueryList = {
      matches: true,
      media: REDUCED_MOTION_QUERY,
      onchange: null,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
      dispatchEvent: () => true,
      addListener: () => undefined,
      removeListener: () => undefined,
    };

    expect(
      getPrefersReducedMotion({
        matchMedia: (query) =>
          query === REDUCED_MOTION_QUERY
            ? mediaQueryList
            : { ...mediaQueryList, matches: false, media: query },
      }),
    ).toBe(true);
  });
});

describe('the app motion settings', () => {
  afterEach(() => {
    act(() => {
      useAppearanceStore.getState().resetToDefaults();
      useAccessibilityStore.getState().resetToDefaults();
    });
  });

  it.each([
    ['full', false],
    ['reduced', true],
    ['none', true],
  ] as const)('animation level %s reduces motion: %s', (level, reduced) => {
    const { result } = renderHook(() => usePrefersReducedMotion());
    act(() => useAppearanceStore.getState().setAnimationLevel(level));
    expect(result.current).toBe(reduced);
    expect(getPrefersReducedMotion()).toBe(reduced);
  });

  it('Reduce Motion reduces motion at every animation level', () => {
    const { result } = renderHook(() => usePrefersReducedMotion());
    act(() => useAccessibilityStore.getState().setReduceMotion(true));
    expect(result.current).toBe(true);
    expect(getPrefersReducedMotion()).toBe(true);
  });
});

it('corrects a server-drawn page after hydration instead of redrawing it', async () => {
  const original = window.matchMedia;
  window.matchMedia = (query: string) =>
    ({
      matches: query === REDUCED_MOTION_QUERY,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }) as unknown as MediaQueryList;
  function Probe() {
    return createElement(
      'i',
      null,
      usePrefersReducedMotion() ? 'still' : 'moving',
    );
  }
  const container = document.createElement('div');
  const onRecoverableError = jest.fn();
  try {
    container.innerHTML = renderToString(createElement(Probe));
    expect(container.textContent).toBe('moving');
    const root = await act(async () =>
      hydrateRoot(container, createElement(Probe), { onRecoverableError }),
    );
    expect(container.textContent).toBe('still');
    expect(onRecoverableError).not.toHaveBeenCalled();
    act(() => root.unmount());
  } finally {
    window.matchMedia = original;
  }
});
