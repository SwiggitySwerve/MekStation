/**
 * The next steps of a finished sandbox battle, where the order button stood.
 */
import React from 'react';

import { AppIcon } from '@/components/ui/AppIcon';

import glass from '../compactBattle/BattleButton.module.css';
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
      className={`${glass.buttons} col-span-full row-start-2 flex flex-wrap justify-end gap-2 p-2 max-md:mb-8 max-md:gap-1 max-md:pb-6`}
      data-testid="sandbox-finished-actions"
      data-map-fit-inset
    >
      {actions.map((action, index) => (
        <button
          key={action.testId}
          type="button"
          data-battle-action={index === 0 ? 'primary' : 'quiet'}
          // All three stand in one line on a phone. The glass of `buttons`
          // outweighs the yellow without `!`.
          className={`inline-flex min-h-11 items-center gap-2 px-3 text-sm max-md:px-2 ${index === 0 ? 'bg-tactical-primary! text-tactical-surface!' : 'text-tactical-text-strong'}`}
          onClick={action.run}
        >
          <AppIcon name={action.icon} size="inline" />
          {action.label}
        </button>
      ))}
    </div>
  );
}
