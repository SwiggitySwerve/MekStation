import { useEffect, useRef } from 'react';

import { IconButton, Notice } from '@/components/ui';
import { useQuickGameSelector } from '@/stores/useQuickGameStore';

/**
 * Why the last press failed. Stands beside the buttons that try again, and
 * comes into view for a player who returns to the top of the page.
 */
export function QuickGameError({
  className,
}: {
  readonly className?: string;
}): React.ReactElement | null {
  const error = useQuickGameSelector((state) => state.error);
  const clearError = useQuickGameSelector((state) => state.clearError);
  const place = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (error) place.current?.scrollIntoView?.({ block: 'nearest' });
  }, [error]);
  if (!error) return null;
  return (
    <div ref={place} className={className}>
      <Notice
        action={
          <IconButton icon="close" label="Dismiss error" onClick={clearError} />
        }
      >
        {error}
      </Notice>
    </div>
  );
}
