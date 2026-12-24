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
  const nativeEvent = new KeyboardEvent('keydown', {
    key,
    bubbles: true,
    cancelable: true,
  });

  // Create a mock object that satisfies React.KeyboardEvent interface
  // Using a plain object avoids issues with read-only properties on native events
  const mockPreventDefault = options?.preventDefault ?? jest.fn();

  // @ts-expect-error - Partial mock of KeyboardEvent for testing
  const reactEvent: React.KeyboardEvent = {
    // Native event properties
    key,
    code: nativeEvent.code,
    keyCode: nativeEvent.keyCode,
    charCode: nativeEvent.charCode,
    which: nativeEvent.which,
    altKey: nativeEvent.altKey,
    ctrlKey: nativeEvent.ctrlKey,
    metaKey: nativeEvent.metaKey,
    shiftKey: nativeEvent.shiftKey,
    repeat: nativeEvent.repeat,
    location: nativeEvent.location,
    locale: '',
    getModifierState: (key: string) => nativeEvent.getModifierState(key),

    // UIEvent properties
    detail: 0,
    view: null,

    // Base event properties - using empty div as placeholder for event targets
    nativeEvent,
    currentTarget: document.createElement('div'),
    target: document.createElement('div'),
    bubbles: nativeEvent.bubbles,
    cancelable: nativeEvent.cancelable,
    defaultPrevented: nativeEvent.defaultPrevented,
    eventPhase: nativeEvent.eventPhase,
    isTrusted: nativeEvent.isTrusted,
    timeStamp: nativeEvent.timeStamp,
    type: nativeEvent.type,

    // React synthetic event methods
    preventDefault: mockPreventDefault,
    stopPropagation: jest.fn(),
    isDefaultPrevented: () => false,
    isPropagationStopped: () => false,
    persist: () => {
      /* no-op for synthetic events */
    },
  } as React.KeyboardEvent;

  return reactEvent;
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
