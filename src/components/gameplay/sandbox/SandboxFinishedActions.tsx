/**
 * The next steps of a finished sandbox battle. Reset Battle is last and
 * yellow, on the edges where the yellow order button of the running battle is.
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
      // The grid's last row, on its side and upright.
      className={`${glass.buttons} col-span-full row-start-[-2] flex justify-end gap-2 pl-2`}
      data-testid="sandbox-finished-actions"
      data-map-fit-inset
    >
      {[...actions].reverse().map((action) => {
        const primary = action.testId === 'sandbox-reset';
        return (
          <button
            key={action.testId}
            type="button"
            data-battle-action={primary ? 'primary' : 'quiet'}
            // All three stand in one line on a phone. The glass of `buttons`
            // outweighs the yellow without `!`.
            className={`inline-flex h-11 items-center gap-2 px-3 text-sm whitespace-nowrap max-md:gap-1 max-md:px-1 ${primary ? 'bg-tactical-primary! text-tactical-surface!' : 'text-tactical-text-strong'}`}
            onClick={action.run}
          >
            {/* Narrower than this the three would cover the roster button. */}
            <AppIcon
              name={action.icon}
              size="inline"
              className="max-[379px]:hidden"
            />
            {action.label}
          </button>
        );
      })}
    </div>
  );
}
