import React from 'react';

import { AppIcon, Button } from '@/components/ui';

/** Opens the filters over a list; says how many of them are in use. */
export function FiltersButton({
  open,
  count,
  onToggle,
  className = '',
}: {
  readonly open: boolean;
  readonly count: number;
  readonly onToggle: () => void;
  readonly className?: string;
}): React.ReactElement {
  return (
    <Button
      variant={count > 0 ? 'secondary' : 'ghost'}
      aria-expanded={open}
      onClick={onToggle}
      className={className}
      leftIcon={
        <AppIcon name={open ? 'chevron-down' : 'chevron-right'} size="inline" />
      }
    >
      Filters
      {count > 0 && <span className="tabular-nums">({count})</span>}
    </Button>
  );
}
