/* oxlint-disable @typescript-eslint/no-unsafe-return */
/**
 * Tests for Debounce Hooks
 *
 * @module hooks/__tests__/useDebounce.test
 */

import { renderHook, act, waitFor } from '@testing-library/react';

import { useDebounce } from '../useDebounce';

describe('useDebounce', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.restoreAllMocks();
    jest.clearAllTimers();
  });

  it('should return initial value immediately', () => {
    const { result } = renderHook(() => useDebounce('initial', 300));
    expect(result.current).toBe('initial');
  });

  it('should debounce value updates', async () => {
    const { result, rerender } = renderHook(
      ({ value, delay }) => useDebounce(value, delay),
      {
        initialProps: { value: 'initial', delay: 300 },
      },
    );

    expect(result.current).toBe('initial');

    // Update value multiple times rapidly
    rerender({ value: 'first', delay: 300 });
    rerender({ value: 'second', delay: 300 });
    rerender({ value: 'third', delay: 300 });

    // Value should still be initial (debounced)
    expect(result.current).toBe('initial');

    // Fast-forward time by 299ms (not quite enough)
    act(() => {
      jest.advanceTimersByTime(299);
    });
    expect(result.current).toBe('initial');

    // Fast-forward the remaining 1ms
    await act(async () => {
      jest.advanceTimersByTime(1);
    });

    // Now value should update to the last value
    await waitFor(() => {
      expect(result.current).toBe('third');
    });
  });

  it('should reset timer on each value change', async () => {
    const { result, rerender } = renderHook(
      ({ value }) => useDebounce(value, 300),
      {
        initialProps: { value: 'initial' },
      },
    );

    rerender({ value: 'first' });

    // Wait 200ms
    act(() => {
      jest.advanceTimersByTime(200);
    });

    // Change value again (should reset timer)
    rerender({ value: 'second' });

    // Wait another 200ms (total 400ms from first change)
    act(() => {
      jest.advanceTimersByTime(200);
    });

    // Should still be initial (timer was reset)
    expect(result.current).toBe('initial');

    // Wait the final 100ms
    await act(async () => {
      jest.advanceTimersByTime(100);
    });

    // Now should be updated to 'second'
    await waitFor(() => {
      expect(result.current).toBe('second');
    });
  });

  it('should handle complex objects', async () => {
    const obj1 = { id: 1, name: 'first' };
    const obj2 = { id: 2, name: 'second' };

    const { result, rerender } = renderHook(
      ({ value }) => useDebounce(value, 300),
      {
        initialProps: { value: obj1 },
      },
    );

    expect(result.current).toBe(obj1);

    rerender({ value: obj2 });

    await act(async () => {
      jest.advanceTimersByTime(300);
    });

    await waitFor(() => {
      expect(result.current).toBe(obj2);
    });
  });

  it('should handle delay changes', async () => {
    const { result, rerender } = renderHook(
      ({ value, delay }) => useDebounce(value, delay),
      {
        initialProps: { value: 'initial', delay: 300 },
      },
    );

    rerender({ value: 'updated', delay: 100 });

    // Wait 100ms (new delay)
    await act(async () => {
      jest.advanceTimersByTime(100);
    });

    await waitFor(() => {
      expect(result.current).toBe('updated');
    });
  });
});
