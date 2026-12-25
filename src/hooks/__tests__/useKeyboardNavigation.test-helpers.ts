import { renderHook, act } from '@testing-library/react';

import { useTabKeyboardNavigation } from '@/hooks/useKeyboardNavigation';

/**
 * Create a mock React.KeyboardEvent for testing.
 * We create a plain object that satisfies the React.KeyboardEvent interface.
 */
function createMockReactKeyboardEvent(
  key: string,
  options?: { preventDefault?: jest.Mock },
): React.KeyboardEvent {
  const mockPreventDefault = options?.preventDefault ?? jest.fn();

  return {
    key,
    preventDefault: mockPreventDefault,
  } as unknown as React.KeyboardEvent;
}

describe('useTabKeyboardNavigation', () => {
  const tabs = [{ id: 'tab1' }, { id: 'tab2' }, { id: 'tab3' }];
  const onTabChange = jest.fn();

  beforeEach(() => {
    onTabChange.mockClear();
  });

  it('should navigate left', () => {
    const { result } = renderHook(() =>
      useTabKeyboardNavigation(tabs, 'tab2', onTabChange),
    );

    const preventDefault = jest.fn();
    const event = createMockReactKeyboardEvent('ArrowLeft', { preventDefault });
    act(() => {
      result.current(event);
    });

    expect(onTabChange).toHaveBeenCalledWith('tab1');
    expect(preventDefault).toHaveBeenCalled();
  });

  it('should navigate right', () => {
    const { result } = renderHook(() =>
      useTabKeyboardNavigation(tabs, 'tab2', onTabChange),
    );

    const preventDefault = jest.fn();
    const event = createMockReactKeyboardEvent('ArrowRight', {
      preventDefault,
    });
    act(() => {
      result.current(event);
    });

    expect(onTabChange).toHaveBeenCalledWith('tab3');
  });

  it('should wrap to last tab when navigating left from first', () => {
    const { result } = renderHook(() =>
      useTabKeyboardNavigation(tabs, 'tab1', onTabChange),
    );

    const preventDefault = jest.fn();
    const event = createMockReactKeyboardEvent('ArrowLeft', { preventDefault });
    act(() => {
      result.current(event);
    });

    expect(onTabChange).toHaveBeenCalledWith('tab3');
  });

  it('should wrap to first tab when navigating right from last', () => {
    const { result } = renderHook(() =>
      useTabKeyboardNavigation(tabs, 'tab3', onTabChange),
    );

    const preventDefault = jest.fn();
    const event = createMockReactKeyboardEvent('ArrowRight', {
      preventDefault,
    });
    act(() => {
      result.current(event);
    });

    expect(onTabChange).toHaveBeenCalledWith('tab1');
  });

  it('should navigate to first tab on Home', () => {
    const { result } = renderHook(() =>
      useTabKeyboardNavigation(tabs, 'tab2', onTabChange),
    );

    const preventDefault = jest.fn();
    const event = createMockReactKeyboardEvent('Home', { preventDefault });
    act(() => {
      result.current(event);
    });

    expect(onTabChange).toHaveBeenCalledWith('tab1');
  });

  it('should navigate to last tab on End', () => {
    const { result } = renderHook(() =>
      useTabKeyboardNavigation(tabs, 'tab2', onTabChange),
    );

    const preventDefault = jest.fn();
    const event = createMockReactKeyboardEvent('End', { preventDefault });
    act(() => {
      result.current(event);
    });

    expect(onTabChange).toHaveBeenCalledWith('tab3');
  });

  it('should not navigate if active tab not found', () => {
    const { result } = renderHook(() =>
      useTabKeyboardNavigation(tabs, 'nonexistent', onTabChange),
    );

    const preventDefault = jest.fn();
    const event = createMockReactKeyboardEvent('ArrowRight', {
      preventDefault,
    });
    act(() => {
      result.current(event);
    });

    expect(onTabChange).not.toHaveBeenCalled();
  });
});
