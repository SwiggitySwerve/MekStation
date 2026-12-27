import { renderHook, act } from '@testing-library/react';

import { useTabKeyboardNavigation } from '@/hooks/useKeyboardNavigation';

/**
 * Create a mock React.KeyboardEvent for testing.
 * We create a plain object that satisfies the React.KeyboardEvent interface.
 */
function createMockReactKeyboardEvent(
  key: string,
  preventDefault: jest.Mock,
): React.KeyboardEvent {
  return { key, preventDefault } as unknown as React.KeyboardEvent;
}

describe('useTabKeyboardNavigation', () => {
  const tabs = [{ id: 'tab1' }, { id: 'tab2' }, { id: 'tab3' }];
  const onTabChange = jest.fn();

  beforeEach(() => {
    onTabChange.mockClear();
  });

  it.each([
    ['should navigate left', 'tab2', 'ArrowLeft', 'tab1'],
    ['should navigate right', 'tab2', 'ArrowRight', 'tab3'],
    [
      'should wrap to last tab when navigating left from first',
      'tab1',
      'ArrowLeft',
      'tab3',
    ],
    [
      'should wrap to first tab when navigating right from last',
      'tab3',
      'ArrowRight',
      'tab1',
    ],
    ['should navigate to first tab on Home', 'tab2', 'Home', 'tab1'],
    ['should navigate to last tab on End', 'tab2', 'End', 'tab3'],
  ])('%s', (_title, activeTab, key, expected) => {
    const { result } = renderHook(() =>
      useTabKeyboardNavigation(tabs, activeTab, onTabChange),
    );

    const preventDefault = jest.fn();
    const event = createMockReactKeyboardEvent(key, preventDefault);
    act(() => {
      result.current(event);
    });

    expect(onTabChange).toHaveBeenCalledWith(expected);
    expect(preventDefault).toHaveBeenCalled();
  });

  it('should not navigate if active tab not found', () => {
    const { result } = renderHook(() =>
      useTabKeyboardNavigation(tabs, 'nonexistent', onTabChange),
    );

    const preventDefault = jest.fn();
    const event = createMockReactKeyboardEvent('ArrowRight', preventDefault);
    act(() => {
      result.current(event);
    });

    expect(onTabChange).not.toHaveBeenCalled();
  });
});
