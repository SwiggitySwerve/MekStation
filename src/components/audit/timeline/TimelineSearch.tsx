/**
 * TimelineSearch Component
 * Debounced search input for full-text event search.
 */

import React, { useState, useEffect, useRef, useCallback } from 'react';

import { AppIcon } from '@/components/ui/AppIcon';

// =============================================================================
// Types
// =============================================================================

export interface TimelineSearchProps {
  /** Current search value */
  value: string;
  /** Callback when search value changes (debounced) */
  onChange: (value: string) => void;
  /** Placeholder text */
  placeholder?: string;
  /** Custom class name */
  className?: string;
  /** Debounce delay in milliseconds */
  debounceMs?: number;
}

// =============================================================================
// Component
// =============================================================================

export function TimelineSearch({
  value,
  onChange,
  placeholder = 'Search events...',
  className = '',
  debounceMs = 300,
}: TimelineSearchProps): React.ReactElement {
  // Local state for immediate input feedback
  const [localValue, setLocalValue] = useState(value);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  // Sync local value when external value changes
  useEffect(() => {
    setLocalValue(value);
  }, [value]);

  // Handle input change with debounce
  const handleChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const newValue = e.target.value;
      setLocalValue(newValue);

      // Clear existing timeout
      if (debounceRef.current) {
        clearTimeout(debounceRef.current);
      }

      // Set new timeout for debounced callback
      debounceRef.current = setTimeout(() => {
        onChange(newValue);
      }, debounceMs);
    },
    [onChange, debounceMs],
  );

  // Clear search
  const handleClear = useCallback(() => {
    setLocalValue('');
    onChange('');
    inputRef.current?.focus();
  }, [onChange]);

  // Cleanup timeout on unmount
  useEffect(() => {
    return () => {
      if (debounceRef.current) {
        clearTimeout(debounceRef.current);
      }
    };
  }, []);

  // Handle keyboard shortcuts
  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLInputElement>) => {
      // Escape to clear
      if (e.key === 'Escape' && localValue) {
        e.preventDefault();
        handleClear();
      }
    },
    [localValue, handleClear],
  );

  return (
    <div className={`relative ${className}`}>
      {/* Search Icon */}
      <div className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3">
        <AppIcon name="search" className="text-text-theme-muted" />
      </div>

      {/* Input Field */}
      <input
        ref={inputRef}
        type="text"
        value={localValue}
        onChange={handleChange}
        onKeyDown={handleKeyDown}
        placeholder={placeholder}
        className={`bg-surface-raised/50 border-border-theme text-text-theme-primary placeholder-text-theme-muted focus:border-accent focus:ring-accent/20 w-full rounded-lg border py-2.5 pr-10 pl-10 transition-colors duration-200 focus:ring-1 focus:outline-none`}
      />

      {/* Clear Button */}
      {localValue && (
        <button
          type="button"
          onClick={handleClear}
          className="text-text-theme-muted hover:text-text-theme-primary absolute inset-y-0 right-0 flex items-center pr-3 transition-colors"
        >
          <AppIcon name="close" />
        </button>
      )}

      {/* Loading indicator during debounce */}
      {localValue !== value && (
        <div className="absolute inset-y-0 right-8 flex items-center pr-2">
          <div className="bg-accent h-1.5 w-1.5 animate-pulse rounded-full" />
        </div>
      )}
    </div>
  );
}
