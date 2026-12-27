/**
 * Debounce Hook
 *
 * Delays a changing value to prevent excessive updates during rapid user input.
 *
 * @module hooks/useDebounce
 */

import { useState, useEffect } from 'react';

/**
 * Debounces a value by delaying updates until after the specified delay
 * has elapsed since the last change.
 *
 * @param delay - Milliseconds (default: 300)
 */
export function useDebounce<T>(value: T, delay: number = 300): T {
  const [debouncedValue, setDebouncedValue] = useState<T>(value);

  useEffect(() => {
    // Set up timeout to update debounced value
    const timeoutId = setTimeout(() => {
      setDebouncedValue(value);
    }, delay);

    // Cleanup: cancel pending update on value change or unmount
    return () => {
      clearTimeout(timeoutId);
    };
  }, [value, delay]);

  return debouncedValue;
}
