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
 * @template T - Value type
 * @param value - The value to debounce
 * @param delay - The number of milliseconds to delay (default: 300)
 * @returns The debounced value
 *
 * @example
 * ```typescript
 * function SearchInput() {
 *   const [query, setQuery] = useState('');
 *   const debouncedQuery = useDebounce(query, 300);
 *
 *   // This effect only runs 300ms after the user stops typing
 *   useEffect(() => {
 *     if (debouncedQuery) {
 *       performSearch(debouncedQuery);
 *     }
 *   }, [debouncedQuery]);
 *
 *   return <input value={query} onChange={(e) => setQuery(e.target.value)} />;
 * }
 * ```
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
