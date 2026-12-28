/**
 * Locked orders disclosure for the command deck.
 *
 * Orders the registry refuses stay reachable and explained, but they no
 * longer fill the row. A single toggle, a lock and a number, says how many
 * are locked; its name is in the tooltip and for screen readers. It opens
 * a panel above the dock that says each reason once, over the orders it locks.
 * Escape closes the panel and returns focus to the toggle.
 */

import React, { useCallback, useEffect, useId, useRef, useState } from 'react';

import type { ITacticalCommand } from '@/types/gameplay';

import { AppIcon } from '@/components/ui/AppIcon';

import type { IDockCommandEntry } from './TacticalActionDock.model';

import { useBattleSurface } from '../compactBattle/BattleSurface';
import { isDangerCommand } from './TacticalActionDock.commandButton';
import { describeLockedOrders } from './TacticalActionDock.model';
import {
  LOCKED_ORDER_BUTTON,
  HOTKEY_CHIP,
  POPOVER_PANEL,
  QUIET_BUTTON,
} from './TacticalActionDock.theme';

export const DOCK_CATEGORY_LABELS: Record<
  ITacticalCommand['category'],
  string
> = {
  movement: 'Movement',
  facing: 'Facing',
  weapon: 'Weapons',
  physical: 'Physical',
  'heat-end': 'Phase',
  utility: 'Unit',
  gm: 'GM',
};

function LockedOrderRow({
  command,
  reasonId,
}: {
  readonly command: ITacticalCommand;
  readonly reasonId: string;
}): React.ReactElement {
  const danger = isDangerCommand(command);
  return (
    <li>
      <button
        type="button"
        disabled
        aria-disabled
        aria-describedby={reasonId}
        aria-label={
          danger ? `${command.label} (requires confirmation)` : command.label
        }
        className={LOCKED_ORDER_BUTTON}
        data-testid={`command-btn-${command.id}`}
        data-command-id={command.id}
        data-command-category={command.category}
        data-command-danger={danger ? 'true' : 'false'}
        data-command-tone="locked"
      >
        <span className="text-tactical-text-secondary">{command.label}</span>
        {command.hotkey && (
          <kbd className={HOTKEY_CHIP} aria-hidden="true">
            ({command.hotkey})
          </kbd>
        )}
      </button>
    </li>
  );
}

export function LockedOrdersDisclosure({
  entries,
}: {
  readonly entries: readonly IDockCommandEntry[];
}): React.ReactElement | null {
  const battle = useBattleSurface();
  const inline = battle?.panel === 'orders';
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const toggleRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const wrapperRef = useRef<HTMLDivElement>(null);

  const close = useCallback((restoreFocus: boolean) => {
    setOpen(false);
    if (restoreFocus) toggleRef.current?.focus();
  }, []);

  useEffect(() => {
    if (!open) return;
    panelRef.current?.focus();
    const onPointerDown = (event: PointerEvent) => {
      if (!wrapperRef.current?.contains(event.target as Node)) close(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [open, close]);

  if (entries.length === 0) return null;
  const name = `${open ? 'Hide' : 'Show'} ${describeLockedOrders(entries.length)}`;
  const groups = new Map<string, readonly IDockCommandEntry[]>();
  for (const entry of entries) {
    const { availability } = entry;
    const reason = availability.available ? '' : availability.reason;
    groups.set(reason, [...(groups.get(reason) ?? []), entry]);
  }

  return (
    <div data-locked-orders="" className="relative" ref={wrapperRef}>
      <button
        ref={toggleRef}
        type="button"
        className={`${QUIET_BUTTON} min-w-11`}
        title={name}
        aria-expanded={open}
        aria-controls={panelId}
        aria-label={name}
        onClick={() => setOpen((value) => !value)}
        data-testid="tactical-action-dock-locked-toggle"
      >
        <AppIcon
          name="lock"
          size="inline"
          className="fill-none stroke-current"
        />
        {inline && !battle?.melee && <span>Locked Orders</span>}
        <span>{entries.length}</span>
      </button>
      <div
        ref={panelRef}
        id={panelId}
        role="group"
        aria-label="Locked orders"
        tabIndex={-1}
        hidden={!open}
        className={inline ? 'px-2' : POPOVER_PANEL}
        data-testid="tactical-action-dock-locked-panel"
        onKeyDown={(event) => {
          if (event.key !== 'Escape') return;
          event.stopPropagation();
          close(true);
        }}
      >
        {[...groups].map(([reason, locked]) => {
          const reasonId = `command-disabled-reason-${locked[0].command.id}`;
          return (
            <section key={reason} aria-labelledby={reasonId} className="pb-1">
              <h3
                id={reasonId}
                data-testid={reasonId}
                className="text-tactical-allied px-1 pt-1 text-xs font-semibold"
              >
                {reason}
              </h3>
              <ul className="flex flex-wrap gap-x-2">
                {locked.map(({ command }) => (
                  <LockedOrderRow
                    key={command.id}
                    command={command}
                    reasonId={reasonId}
                  />
                ))}
              </ul>
            </section>
          );
        })}
      </div>
    </div>
  );
}
