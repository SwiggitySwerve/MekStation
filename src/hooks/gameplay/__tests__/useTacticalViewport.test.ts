/**
 * Tests for useTacticalViewport
 *
 * Covers §1.1 breakpoint resolution and §1.2 hook behaviour.
 *
 * Strategy:
 *   - `window.innerWidth` / `window.innerHeight` are set via Object.defineProperty
 *     before each test so we can exercise the full breakpoint matrix without
 *     triggering real resize events.
 *   - SSR path (typeof window === 'undefined') is not tested here because Jest
 *     runs in jsdom which always has `window`.
 */

import { act, renderHook } from '@testing-library/react';

import { useTacticalViewport } from '../useTacticalViewport';

// =============================================================================
// Helpers
// =============================================================================

function setViewport(width: number, height: number): void {
  Object.defineProperty(window, 'innerWidth', {
    writable: true,
    configurable: true,
    value: width,
  });
  Object.defineProperty(window, 'innerHeight', {
    writable: true,
    configurable: true,
    value: height,
  });
}

// =============================================================================
// Breakpoint resolution tests
// =============================================================================

describe('useTacticalViewport — breakpoint resolution', () => {
  it('applies the new layout before a roster can be scrolled on the old one', () => {
    setViewport(768, 844);
    const { result } = renderHook(() => useTacticalViewport());
    expect(result.current.breakpoint).toBe('tablet');

    const resize = (width: number, height: number) => {
      setViewport(width, height);
      act(() => {
        window.dispatchEvent(new Event('resize'));
      });
    };

    resize(390, 844);
    expect(result.current.breakpoint).toBe('phone');
    resize(844, 390);
    expect(result.current.breakpoint).toBe('constrained-height');
    resize(1024, 768);
    expect(result.current.breakpoint).toBe('laptop');
  });

  it('returns phone breakpoint for width < 768 px', () => {
    setViewport(375, 812);
    const { result } = renderHook(() => useTacticalViewport());
    expect(result.current.breakpoint).toBe('phone');
  });

  it('returns tablet breakpoint for width 768–1023 px', () => {
    setViewport(768, 1024);
    const { result } = renderHook(() => useTacticalViewport());
    expect(result.current.breakpoint).toBe('tablet');
  });

  it('returns laptop breakpoint for width 1024–1279 px', () => {
    setViewport(1024, 768);
    const { result } = renderHook(() => useTacticalViewport());
    expect(result.current.breakpoint).toBe('laptop');
  });

  it('returns desktop breakpoint for width 1280–1535 px', () => {
    setViewport(1280, 900);
    const { result } = renderHook(() => useTacticalViewport());
    expect(result.current.breakpoint).toBe('desktop');
  });

  it('returns ultrawide breakpoint for width >= 1536 px', () => {
    setViewport(1536, 900);
    const { result } = renderHook(() => useTacticalViewport());
    expect(result.current.breakpoint).toBe('ultrawide');
  });

  it('constrained-height overrides width breakpoint when height < 600 px', () => {
    // Width would be desktop (1280 px) but height is below threshold.
    setViewport(1280, 599);
    const { result } = renderHook(() => useTacticalViewport());
    expect(result.current.breakpoint).toBe('constrained-height');
  });

  it('does NOT trigger constrained-height at exactly 600 px height', () => {
    setViewport(1280, 600);
    const { result } = renderHook(() => useTacticalViewport());
    expect(result.current.breakpoint).toBe('desktop');
  });
});
