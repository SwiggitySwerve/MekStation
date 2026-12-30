/**
 * The dock's single command control, its danger predicate, and the gate
 * resolver that decides whether a command may answer for itself.
 */

import React, { useState } from 'react';

import type {
  CommandAvailability,
  ITacticalCommand,
  ITacticalCommandContext,
} from '@/types/gameplay';

import { AppIcon, type AppIconName } from '@/components/ui/AppIcon';
import { isGmTacticalCommandId } from '@/lib/interventions';
import { ARM_FLIP_ORDER_ID } from '@/utils/gameplay/armFlip';
import { isMountOrder } from '@/utils/gameplay/directionalTorsoMounts';

import { useBattleSurface } from '../compactBattle/BattleSurface';
import { BattleAction } from '../compactBattle/BattleWindow';
import {
  isAmmoDumpCommand,
  SWITCH_EQUIPMENT_COMMAND,
  UNIT_ORDER_COMMAND,
} from './commands/facingCommands';
import { gmCommandDisplay } from './commands/gmReferralCommands';
import { CommandTooltip } from './CommandTooltip';
import {
  ADVANCE_BUTTON,
  GATED_BUTTON,
  HOTKEY_CHIP,
  ORDER_BUTTON,
  RISKY_BUTTON,
} from './TacticalActionDock.theme';

/** A refusal or a note in view under its button, on the board's own ground. */
const LINE_BELOW = 'text-tactical-text-strong block px-2 pb-1 text-xs';

export type CommandButtonVariant = 'order' | 'advance' | 'risky';

interface CommandButtonProps {
  readonly command: ITacticalCommand;
  readonly availability: CommandAvailability;
  readonly onActivate: (trigger: HTMLButtonElement) => void;
  /** Visual weight. Danger commands always render as `risky`. */
  readonly variant?: CommandButtonVariant;
  /** Show why the order is refused under the button, not only on hover. */
  readonly showReason?: boolean;
  readonly emptyCorrection?: boolean;
}

/** Commands the local movement and battle menu can expose in an icon row. */
const COMPACT_ICONS: Readonly<Partial<Record<string, AppIconName>>> = {
  [`${UNIT_ORDER_COMMAND}.shut-down`]: 'power',
  [`${UNIT_ORDER_COMMAND}.start-up`]: 'power',
  'utility.eject': 'ejected',
  'utility.withdraw': 'sign-out',
  'utility.concede': 'concede',
  'movement.cancel': 'close',
  'movement.activate-masc': 'chevrons-right',
  'movement.activate-supercharger': 'speed',
  'movement.altitudeUp': 'arrow-up',
  'movement.altitudeDown': 'arrow-down',
  'movement.convert.mek': 'mech',
  'movement.convert.airmek': 'chevron-up',
  'movement.convert.fighter': 'play',
  'movement.convert.vehicle': 'chevrons-right',
};

/** The hexsides a mount turns to, clockwise from the unit's front. */
const MOUNT_FACINGS = [
  'Front',
  'Front Right',
  'Rear Right',
  'Rear',
  'Rear Left',
  'Front Left',
];

interface IOrderPicture {
  readonly icon: AppIconName;
  /** Degrees clockwise: the drawing points the way the order turns. */
  readonly turn?: number;
  /** Which mount, where one picture serves several. */
  readonly reading?: string;
}

/**
 * The orders that are a picture in the battle, their name in the tooltip. On a
 * small screen two or more of them share one row (`data-icon-order` in
 * BattleSystems.module.css); any other order takes a row of its own there.
 */
const SPOT = 'utility.request-spot';
function orderPicture({
  id,
  label,
}: ITacticalCommand): IOrderPicture | undefined {
  if (id === SPOT) return { icon: 'spotter' };
  const order = id.slice(SWITCH_EQUIPMENT_COMMAND.length + 1);
  if (order === ARM_FLIP_ORDER_ID)
    return { icon: label === 'Arms Forward' ? 'arm-forward' : 'arm-flip' };
  if (!isMountOrder(order)) return undefined;
  const [, facing = '', location = ''] =
    /^Turn Mount (.+) \((.+)\)$/.exec(label) ?? [];
  return {
    icon: 'firing-arc',
    turn: MOUNT_FACINGS.indexOf(facing) * 60,
    reading: location
      .split(' ')
      .map((word) => word[0])
      .join(''),
  };
}

/**
 * A row of the dump list says only which bin; the list's button says the rest.
 * "Dump Ammunition (LRM 20, Left Torso, 6 rounds)" is
 * "LRM 20 · Left Torso · 6 rounds".
 */
export function dumpRow(command: ITacticalCommand) {
  const [, order, bin] =
    (isAmmoDumpCommand(command) &&
      /^(Dump|Keep) Ammunition \((.+)\)$/.exec(command.label)) ||
    [];
  return bin
    ? { bin: bin.split(', ').join(' · '), keep: order === 'Keep' }
    : undefined;
}

export function CommandButton({
  command,
  availability,
  onActivate,
  variant = 'order',
  showReason = false,
  emptyCorrection,
}: CommandButtonProps): React.ReactElement {
  const [hover, setHover] = useState(false);
  const disabled = !availability.available;
  const danger = isDangerCommand(command);
  const surface = useBattleSurface();
  const icon = surface !== null ? COMPACT_ICONS[command.id] : undefined;
  const picture = orderPicture(command);
  // Off the battle surface the words stay beside the picture.
  const words = picture !== undefined && surface === null;
  const gm = isGmTacticalCommandId(command.id)
    ? gmCommandDisplay(command.id, surface?.gmAdvanceIcon)
    : undefined;
  const dump = dumpRow(command);
  const tone = danger ? 'risky' : variant;
  const className = disabled
    ? GATED_BUTTON
    : tone === 'risky'
      ? RISKY_BUTTON
      : tone === 'advance'
        ? ADVANCE_BUTTON
        : ORDER_BUTTON;
  const control = {
    disabled,
    onClick: (event: React.MouseEvent<HTMLButtonElement>) =>
      onActivate(event.currentTarget),
    'data-testid': 'command-btn-' + command.id,
    'data-command-id': command.id,
    'data-command-category': command.category,
    'data-command-danger': danger ? 'true' : 'false',
    'data-command-tone': tone,
    'aria-disabled': disabled,
    'aria-describedby': disabled
      ? 'command-disabled-reason-' + command.id
      : command.note && 'command-note-' + command.id,
  };

  return (
    <div
      className="relative"
      data-icon-order={((picture || icon) && !showReason) || undefined}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      onFocus={() => setHover(true)}
      onBlur={() => setHover(false)}
    >
      {gm ? (
        <BattleAction
          {...control}
          icon={gm.icon}
          label={command.label}
          title={
            availability.available
              ? command.label
              : command.label + ' — ' + availability.reason
          }
          data-empty-correction={emptyCorrection || undefined}
        />
      ) : (
        <button
          {...control}
          type="button"
          className={
            surface && command.category === 'physical'
              ? 'flex min-h-11 w-full items-center gap-2 px-2 text-sm'
              : className
          }
          aria-label={
            danger ? `${command.label} (requires confirmation)` : command.label
          }
          title={command.label}
        >
          {picture && (
            <AppIcon
              name={picture.icon}
              size={words ? 'inline' : 'control'}
              style={
                picture.turn
                  ? { transform: `rotate(${picture.turn}deg)` }
                  : undefined
              }
            />
          )}
          {!words && picture?.reading}
          {icon ? (
            <AppIcon name={icon} className="size-5" />
          ) : picture ? (
            words && <span data-order-words>{command.label}</span>
          ) : dump ? (
            <>
              {dump.keep && <AppIcon name="undo" size="inline" />}
              <span className="min-w-0 truncate">{dump.bin}</span>
            </>
          ) : (
            command.label
          )}
          {!icon && command.hotkey && (
            <kbd className={HOTKEY_CHIP} aria-hidden="true">
              ({command.hotkey})
            </kbd>
          )}
        </button>
      )}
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
      {hover && !gm && !icon && !(disabled && showReason) && (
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
