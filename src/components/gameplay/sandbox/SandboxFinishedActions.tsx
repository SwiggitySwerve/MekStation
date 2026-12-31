/**
 * The next steps of a finished sandbox battle, where the order button stood.
 */
import React from 'react';

import { Button } from '@/components/ui';
import { AppIcon } from '@/components/ui/AppIcon';

import { useSandboxActions } from './useSandboxActions';

/** Draws nothing outside the sandbox battle. */
export function SandboxFinishedActions({
  fullscreenExit,
}: {
  readonly fullscreenExit: () => Promise<void>;
}): React.ReactElement | null {
  const actions = useSandboxActions(fullscreenExit);
  if (!actions) return null;
  return (
    <div
      className="col-span-full row-start-2 flex flex-wrap justify-end gap-2 p-2 max-md:mb-14 max-md:gap-1"
      data-testid="sandbox-finished-actions"
      data-map-fit-inset
    >
      {actions.map((action, index) => (
        <Button
          key={action.testId}
          variant={index === 0 ? 'primary' : 'secondary'}
          // The plain ones stand on the map.
          // All three stand in one line on a phone.
          className={`max-md:px-2 ${index === 0 ? '' : 'bg-surface-base!'}`}
          leftIcon={<AppIcon name={action.icon} size="inline" />}
          onClick={action.run}
        >
          {action.label}
        </Button>
      ))}
    </div>
  );
}
