/**
 * Locked orders disclosure for the command deck.
 *
 * Orders the registry refuses stay reachable and explained, but they no
 * longer fill the row. A single toggle states how many are locked. It opens
 * a panel above the dock listing each order with its reason, grouped by
 * category. Escape closes the panel and returns focus to the toggle.
 */

import React, { useCallback, useEffect, useId, useRef, useState } from 'react';

import type { ITacticalCommand } from '@/types/gameplay';

import type { IDockCommandEntry } from './TacticalActionDock.model';

import { isDangerCommand } from './TacticalActionDock.commandButton';
import { describeLockedOrders } from './TacticalActionDock.model';
import {
  LOCKED_ORDER_BUTTON,
  HOTKEY_CHIP,
  POPOVER_PANEL,
  QUIET_BUTTON,
  SECTION_LABEL,
} from './TacticalActionDock.theme';
import { groupCommandsByCategory } from './useCommandRegistry';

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
  entry,
}: {
  readonly entry: IDockCommandEntry;
}): React.ReactElement {
  const { command, availability } = entry;
  const reasonId = `command-disabled-reason-${command.id}`;
  const danger = isDangerCommand(command);
  return (
    <li className="flex flex-col gap-0.5 rounded-md px-1 py-1">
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
      <span
        id={reasonId}
        data-testid={reasonId}
        className="text-tactical-allied px-1 text-xs"
      >
        {availability.available ? '' : availability.reason}
      </span>
    </li>
  );
}

export function LockedOrdersDisclosure({
  entries,
}: {
  readonly entries: readonly IDockCommandEntry[];
}): React.ReactElement | null {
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
  const label = describeLockedOrders(entries.length);
  const groups = groupCommandsByCategory(entries.map((e) => e.command));
  const byId = new Map(entries.map((e) => [e.command.id, e]));

  return (
    <div className="relative" ref={wrapperRef}>
      <button
        ref={toggleRef}
        type="button"
        className={QUIET_BUTTON}
        aria-expanded={open}
        aria-controls={panelId}
        aria-label={`${open ? 'Hide' : 'Show'} ${label}`}
        onClick={() => setOpen((value) => !value)}
        data-testid="tactical-action-dock-locked-toggle"
      >
        <svg
          aria-hidden="true"
          viewBox="0 0 16 16"
          className="h-3.5 w-3.5 fill-none stroke-current"
          strokeWidth="1.5"
        >
          <rect x="3" y="7" width="10" height="7" rx="1.5" />
          <path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2" />
        </svg>
        <span>{label}</span>
      </button>
      <div
        ref={panelRef}
        id={panelId}
        role="group"
        aria-label="Locked orders"
        tabIndex={-1}
        hidden={!open}
        className={POPOVER_PANEL}
        data-testid="tactical-action-dock-locked-panel"
        onKeyDown={(event) => {
          if (event.key !== 'Escape') return;
          event.stopPropagation();
          close(true);
        }}
      >
        {groups.map((group) => (
          <section
            key={group.category}
            aria-label={`Locked ${DOCK_CATEGORY_LABELS[group.category]} orders`}
          >
            <h3 className={SECTION_LABEL}>
              {DOCK_CATEGORY_LABELS[group.category]}
            </h3>
            <ul>
              {group.commands.map((command) => {
                const entry = byId.get(command.id);
                return entry ? (
                  <LockedOrderRow key={command.id} entry={entry} />
                ) : null;
              })}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}
