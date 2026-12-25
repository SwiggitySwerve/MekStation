import React from 'react';

import { AppIcon } from './AppIcon';

/** Something is being fetched or worked out. */
export function LoadingState({
  message = 'Loading...',
  fullPage = false,
  inline = false,
  'data-testid': testId,
}: {
  message?: string;
  /** Fill the window instead of standing in its place on the page. */
  fullPage?: boolean;
  /** One line under the button that started it. */
  inline?: boolean;
  'data-testid'?: string;
}): React.ReactElement {
  return (
    <div
      role="status"
      data-testid={testId}
      className={`text-text-theme-secondary flex items-center gap-3 text-sm ${inline ? '' : 'justify-center'} ${fullPage ? 'bg-surface-deep min-h-screen' : inline ? '' : 'py-8'}`}
    >
      <AppIcon
        name="loader"
        size={fullPage ? 'feature' : 'control'}
        className="text-accent animate-spin"
      />
      <p>{message}</p>
    </div>
  );
}

/** Pulsing cards in the place of a grid of cards that is still loading. */
export function LoadingCards({
  count = 4,
  className = 'md:grid-cols-2',
  'data-testid': testId,
}: {
  count?: number;
  /** The column classes of the grid that will stand here. */
  className?: string;
  'data-testid'?: string;
}): React.ReactElement {
  return (
    <div
      role="status"
      aria-label="Loading"
      data-testid={testId}
      className={`grid animate-pulse grid-cols-1 gap-4 ${className}`}
    >
      {Array.from({ length: count }, (_, index) => (
        <div
          key={index}
          className="bg-surface-base/50 border-border-theme-subtle h-32 rounded-xl border"
        />
      ))}
    </div>
  );
}
