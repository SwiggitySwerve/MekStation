/**
 * CommandTooltip — shared tooltip / detail-pane content for tactical
 * commands. Renders label + hotkey hint + (when disabled) the
 * engine-derived disabledReason.
 *
 * Per the spec's `Disabled command explains invalidity` scenario, the
 * disabled reason MUST surface in a tooltip OR detail pane. This
 * component is the tooltip surface; the dock's per-command button
 * shows it on hover/focus.
 */

import React from 'react';

import {
  buildCommandTooltip,
  type CommandAvailability,
  type ITacticalCommand,
} from '@/types/gameplay';

export interface CommandTooltipProps {
  readonly command: ITacticalCommand;
  readonly availability: CommandAvailability;
}

/**
 * Render the tooltip text for a command. Returns null when there is
 * nothing to show (no hotkey, no disabled reason — the label alone
 * is on the button face).
 */
export function CommandTooltip({
  command,
  availability,
}: CommandTooltipProps): React.ReactElement | null {
  const tooltip = buildCommandTooltip(command, availability);
  const hasHotkey = Boolean(tooltip.hotkey);
  const hasReason = Boolean(tooltip.disabledReason);

  if (!hasHotkey && !hasReason) return null;

  return (
    <div
      role="tooltip"
      data-testid={`command-tooltip-${command.id}`}
      className="border-tactical-border bg-tactical-surface text-tactical-text rounded-control pointer-events-none absolute bottom-full left-1/2 z-30 mb-2 -translate-x-1/2 border px-2 py-1 text-xs whitespace-nowrap shadow-lg shadow-black/40"
    >
      <div className="font-normal">{tooltip.label}</div>
      {hasHotkey && (
        <div className="text-tactical-text-muted text-xs">
          Hotkey: <kbd className="font-mono">{tooltip.hotkey}</kbd>
        </div>
      )}
      {hasReason && (
        <div
          className="text-tactical-primary mt-1 text-xs"
          data-testid={`command-disabled-reason-${command.id}`}
        >
          {tooltip.disabledReason}
        </div>
      )}
    </div>
  );
}
