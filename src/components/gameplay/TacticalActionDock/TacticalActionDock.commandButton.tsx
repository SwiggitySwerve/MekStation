/**
 * The dock's single command control, its danger predicate, and the gate
 * resolver that decides whether a command may answer for itself.
 *
 * Extracted from `TacticalActionDock.tsx` when the umbrella 19.2 command
 * gate pushed that file past `max-lines`. The split follows the seam the
 * dock already uses for its `.preview` / `.previewSelect` /
 * `.gmIntervention` siblings rather than inventing a new one.
 */

import React, { useState } from 'react';

import type {
  CommandAvailability,
  ITacticalCommand,
  ITacticalCommandContext,
} from '@/types/gameplay';

import { AppIcon, type AppIconName } from '@/components/ui/AppIcon';
import { ARM_FLIP_ORDER_ID } from '@/utils/gameplay/armFlip';
import { isMountOrder } from '@/utils/gameplay/directionalTorsoMounts';

import { useBattleSurface } from '../compactBattle/BattleSurface';
import { SWITCH_EQUIPMENT_COMMAND } from './commands/facingCommands';
import { CommandTooltip } from './CommandTooltip';
import {
  ADVANCE_BUTTON,
  GATED_BUTTON,
  HOTKEY_CHIP,
  ORDER_BUTTON,
  RISKY_BUTTON,
} from './TacticalActionDock.theme';

/** A refusal or a note in view under its button, on the board's own ground. */
const LINE_BELOW =
  'bg-tactical-surface/90 text-tactical-text mt-1 block w-max max-w-60 rounded-md px-2 py-0.5 text-xs';

/**
 * Every game master order ends with it. The corner panel says it once in its
 * title, and a phone has no room to repeat it.
 */
const GM_SUFFIX = ' (GM)';

export type CommandButtonVariant = 'order' | 'advance' | 'risky';

interface CommandButtonProps {
  readonly command: ITacticalCommand;
  readonly availability: CommandAvailability;
  readonly onActivate: (trigger: HTMLButtonElement) => void;
  /** Visual weight. Danger commands always render as `risky`. */
  readonly variant?: CommandButtonVariant;
  /** Show why the order is refused under the button, not only on hover. */
  readonly showReason?: boolean;
}

/** Commands the local movement and battle menu can expose in an icon row. */
const COMPACT_ICONS: Readonly<Partial<Record<string, AppIconName>>> = {
  'utility.eject': 'upload',
  'utility.withdraw': 'undo',
  'utility.concede': 'stop',
  'movement.cancel': 'close',
  'movement.activate-masc': 'chevrons-right',
  'movement.activate-supercharger': 'flame',
  'movement.altitudeUp': 'arrow-up',
  'movement.altitudeDown': 'arrow-down',
  'movement.convert.mek': 'mech',
  'movement.convert.airmek': 'chevron-up',
  'movement.convert.fighter': 'play',
  'movement.convert.vehicle': 'chevrons-right',
};

/**
 * An order whose icon stands before its words. On a small screen two or more of
 * them share one row as icons (`data-icon-order` in CompactBattle.module.css);
 * an order without an icon takes a row of its own there.
 */
const leadingIcon = (id: string): AppIconName | undefined => {
  if (id === 'utility.request-spot') return 'spotter';
  if (id === `${SWITCH_EQUIPMENT_COMMAND}.${ARM_FLIP_ORDER_ID}`)
    return 'firing-arc';
  return isMountOrder(id.slice(SWITCH_EQUIPMENT_COMMAND.length + 1))
    ? 'rotate-right'
    : undefined;
};

export function CommandButton({
  command,
  availability,
  onActivate,
  variant = 'order',
  showReason = false,
}: CommandButtonProps): React.ReactElement {
  const [hover, setHover] = useState(false);
  const disabled = !availability.available;
  const danger = isDangerCommand(command);
  const surface = useBattleSurface();
  const icon = surface !== null ? COMPACT_ICONS[command.id] : undefined;
  const leading = leadingIcon(command.id);
  const tone = danger ? 'risky' : variant;
  const className = disabled
    ? GATED_BUTTON
    : tone === 'risky'
      ? RISKY_BUTTON
      : tone === 'advance'
        ? ADVANCE_BUTTON
        : ORDER_BUTTON;

  return (
    <div
      className="relative"
      data-icon-order={(leading && !showReason) || undefined}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      onFocus={() => setHover(true)}
      onBlur={() => setHover(false)}
    >
      <button
        type="button"
        disabled={disabled}
        onClick={(event) => onActivate(event.currentTarget)}
        className={className}
        data-testid={`command-btn-${command.id}`}
        data-command-id={command.id}
        data-command-category={command.category}
        data-command-danger={danger ? 'true' : 'false'}
        data-command-tone={tone}
        aria-disabled={disabled}
        aria-describedby={
          disabled
            ? `command-disabled-reason-${command.id}`
            : command.note && `command-note-${command.id}`
        }
        aria-label={
          danger ? `${command.label} (requires confirmation)` : command.label
        }
        title={command.label}
      >
        {leading && <AppIcon name={leading} size="inline" />}
        {icon ? (
          <AppIcon name={icon} className="size-5" />
        ) : leading ? (
          <span data-order-words>{command.label}</span>
        ) : command.category === 'gm' ? (
          <span>
            {command.label.replace(GM_SUFFIX, '')}
            {!surface?.gmTools && (
              <span className="max-sm:hidden">{GM_SUFFIX}</span>
            )}
          </span>
        ) : (
          command.label
        )}
        {!icon && command.hotkey && (
          <kbd className={HOTKEY_CHIP} aria-hidden="true">
            ({command.hotkey})
          </kbd>
        )}
      </button>
      {/*
        The disabled reason, always in the DOM (umbrella 19.2).

        The button has carried `aria-describedby="command-disabled-reason-<id>"`
        since the dock shipped, but nothing ever set that ID - the tooltip
        marks its reason with `data-testid`, which is not an id - so the
        reference dangled and the description reached nobody. Rendering it
        on hover alone could not have fixed that either: a disabled button
        is out of the tab order, so `onFocus` never fires for exactly the
        controls whose reason matters, leaving it reachable only by mouse
        hover. This element is the accessible description; the tooltip
        remains the visible one for sighted users.
      */}
      {!availability.available && (
        <span
          id={`command-disabled-reason-${command.id}`}
          className={showReason ? LINE_BELOW : 'sr-only'}
          data-refusal={showReason || undefined}
        >
          {availability.reason}
        </span>
      )}
      {!disabled && command.note && (
        <span id={`command-note-${command.id}`} className={LINE_BELOW}>
          {command.note}
        </span>
      )}
      {hover && !icon && !(disabled && showReason) && (
        <CommandTooltip command={command} availability={availability} />
      )}
    </div>
  );
}

export function isDangerCommand(command: ITacticalCommand): boolean {
  return (
    command.requiresConfirmation &&
    (command.id === 'utility.eject' ||
      command.id === 'utility.withdraw' ||
      command.id === 'utility.concede')
  );
}

/**
 * Applies the surface gate ahead of a command's own availability.
 *
 * Uniform by construction: when the gate refuses, no command gets to
 * answer for itself. A per-command exception here would be a command
 * dispatching against a board the client already knows is stale.
 *
 * Module-level so the rendering path and the dispatch guard share one
 * definition - a gate that disabled the button but let a programmatic
 * dispatch through would be the worst of both.
 */
export function resolveAvailability(
  command: ITacticalCommand,
  context: ITacticalCommandContext,
  gate: CommandAvailability | undefined,
): CommandAvailability {
  return gate && !gate.available ? gate : command.availability(context);
}
