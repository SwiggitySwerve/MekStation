import { renderHook } from '@testing-library/react';

import { BREAKPOINTS as LAYOUT_BREAKPOINTS } from '@/constants/layout';
import { useDeviceType } from '@/hooks/useDeviceType';

const originalInnerWidth = window.innerWidth;

function setViewportWidth(width: number) {
  Object.defineProperty(window, 'innerWidth', {
    configurable: true,
    value: width,
    writable: true,
  });
}

describe('responsive constants source of truth', () => {
  afterEach(() => {
    Object.defineProperty(window, 'innerWidth', {
      configurable: true,
      value: originalInnerWidth,
      writable: true,
    });
  });

  it('keeps md/mobile breakpoints resolved to 768 across current sites', () => {
    expect(LAYOUT_BREAKPOINTS.MD).toBe(768);

    setViewportWidth(LAYOUT_BREAKPOINTS.MD - 1);
    const { result: mobileResult } = renderHook(() => useDeviceType());
    expect(mobileResult.current.isMobile).toBe(true);

    setViewportWidth(LAYOUT_BREAKPOINTS.MD);
    const { result: tabletResult } = renderHook(() => useDeviceType());
    expect(tabletResult.current.isMobile).toBe(false);
  });

  it('keeps lg/tablet breakpoints resolved to 1024 across current sites', () => {
    expect(LAYOUT_BREAKPOINTS.LG).toBe(1024);
  });
});
