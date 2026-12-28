/**
 * The ammunition dump orders, in every phase. One button per bin is too many
 * to stand on the board, so they open from one button beside the unit.
 */
import React from 'react';

import type { ITacticalCommand } from '@/types/gameplay';

import { AppIcon } from '@/components/ui/AppIcon';

import { dumpRow } from './TacticalActionDock.commandButton';

/** The menu of a phone shows the bins, not the button that opened them. */
function showBins(shelf: HTMLDetailsElement): void {
  const menu = shelf.closest('[data-phone-menu] > div');
  const bins = shelf.lastElementChild;
  if (shelf.open && menu && bins)
    menu.scrollTop +=
      bins.getBoundingClientRect().top - menu.getBoundingClientRect().top;
}

export function AmmoDumpShelf({
  children,
  commands,
}: {
  readonly commands: readonly ITacticalCommand[];
  /** One order button for each bin. */
  readonly children: React.ReactNode;
}): React.ReactElement {
  const ordered = commands.some((command) => dumpRow(command)?.keep);
  const label = ordered ? 'Ammunition dump ordered' : 'Dump Ammunition';
  return (
    <details
      data-icon-order
      onToggle={(event) => showBins(event.currentTarget)}
    >
      <summary
        aria-label={label}
        title={label}
        data-ordered={ordered || undefined}
        className="text-tactical-text-strong rounded-control grid size-11 cursor-pointer list-none place-items-center"
      >
        <AppIcon name="ammo" className="size-5" />
        <span className="hidden" data-ammo-label>
          {label}
        </span>
      </summary>
      {/* Five rows of 44px and a part of the sixth, which says that more follow. */}
      <div className="mt-1 flex max-h-64 max-w-64 flex-col items-start gap-1 overflow-y-auto [&_button]:max-w-full [&_button]:!whitespace-nowrap">
        {children}
      </div>
    </details>
  );
}
