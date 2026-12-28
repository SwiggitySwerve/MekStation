/**
 * PosturePalette (change `tactical-movement-intent-composer`, phase 4,
 * tactical-movement-intent capability, task 4.2).
 *
 * Renders the Posture Actions legal for the unit's current state (Stand Up,
 * Careful Stand, Go Prone, Hull Down, Evade where legal), each as its picture.
 * Its name and rules-derived MP cost, or the reason Live Intersection blocks
 * it, are in the tooltip and the accessible name.
 * Illegal-for-state actions are never rendered (the source already filtered
 * them out).
 *
 * Adding a posture calls `onAddPosture(action, mpCost)` — the store reducer
 * takes the rules-derived cost from the caller; the palette never derives cost.
 */

import React from 'react';

import type { PostureActionType } from '@/types/gameplay';

import { AppIcon, type AppIconName } from '@/components/ui/AppIcon';

import type { IPosturePaletteEntry } from './composer.types';

export interface PosturePaletteProps {
  readonly entries: readonly IPosturePaletteEntry[];
  readonly onAddPosture: (action: PostureActionType, mpCost: number) => void;
  /** What takes a drafted posture back; nothing for one that is not drafted. */
  readonly dropOf?: (action: PostureActionType) => (() => void) | undefined;
}

/** A square of glass like the board's other tools. */
const ICON_ORDER =
  'text-tactical-text-strong focus-visible:ring-tactical-primary disabled:text-tactical-text-muted aria-pressed:text-tactical-primary grid size-11 cursor-pointer place-items-center focus-visible:ring-2 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50';
/** An order is its picture; its name and price are the tooltip. */
const POSTURE_ICON: Readonly<Record<PostureActionType, AppIconName>> = {
  TURN_PRONE: 'turn',
  STAND_UP: 'stand-up',
  CAREFUL_STAND: 'careful-stand',
  HULL_DOWN: 'hull-down',
  GO_PRONE: 'go-prone',
  EVADE: 'evade',
};

/** A turn while prone costs what the facing picked next costs. */
export function posturePrice(entry: IPosturePaletteEntry): string {
  return entry.action === 'TURN_PRONE'
    ? '1 MP per hexside'
    : `${entry.mpCost} MP`;
}

export function PostureButton({
  entry,
  onAddPosture,
  onDrop,
  testId = `posture-action-${entry.action}`,
}: {
  readonly testId?: string;
  readonly entry: IPosturePaletteEntry;
  /** Set while this order is drafted and can be taken back here. */
  readonly onDrop?: () => void;
  readonly onAddPosture: (action: PostureActionType, mpCost: number) => void;
}): React.ReactElement {
  const chosen = onDrop !== undefined;
  const disabled = entry.disabled && !chosen;
  const reasonId = disabled
    ? `posture-disabled-reason-${entry.action}`
    : undefined;

  return (
    <div className="relative flex">
      <button
        type="button"
        disabled={disabled}
        onClick={() => {
          if (onDrop) onDrop();
          else onAddPosture(entry.action, entry.mpCost);
        }}
        data-testid={testId}
        data-posture-action={entry.action}
        data-posture-mp={entry.mpCost}
        data-posture-disabled={disabled ? 'true' : undefined}
        aria-disabled={disabled}
        aria-pressed={chosen}
        aria-describedby={reasonId}
        // Pointer users get the real reason too (keyboard/AT get aria-label
        // and the described-by reason).
        title={`${entry.label} · ${disabled ? entry.disabledReason : posturePrice(entry)}`}
        aria-label={`${entry.label}, ${posturePrice(entry)}${
          disabled ? ` (unavailable: ${entry.disabledReason ?? ''})` : ''
        }`}
        className={ICON_ORDER}
      >
        <AppIcon name={POSTURE_ICON[entry.action]} className="size-6" />
      </button>
      {disabled && entry.disabledReason && (
        <span id={reasonId} className="sr-only">
          {entry.disabledReason}
        </span>
      )}
    </div>
  );
}

export function PosturePalette({
  entries,
  onAddPosture,
  dropOf,
}: PosturePaletteProps): React.ReactElement {
  // A turn while prone is the whole move: nothing else fits beside it.
  const offered = dropOf?.('TURN_PRONE')
    ? entries.filter((entry) => entry.action === 'TURN_PRONE')
    : entries;
  return (
    <div
      className="flex min-w-0 flex-col gap-1"
      data-testid="movement-posture-palette"
      role="group"
      aria-label="Posture actions"
    >
      <span className="text-tactical-text-muted text-[10px] font-semibold tracking-wider uppercase">
        Posture
      </span>
      <div
        className="flex flex-wrap content-start items-stretch gap-1.5"
        data-testid="movement-posture-palette-list"
      >
        {entries.length === 0 && (
          <span
            className="text-tactical-text-muted text-xs"
            data-testid="movement-posture-palette-empty"
          >
            No posture actions available.
          </span>
        )}
        {offered.map((entry) => (
          <PostureButton
            key={entry.action}
            entry={entry}
            onAddPosture={onAddPosture}
            onDrop={dropOf?.(entry.action)}
          />
        ))}
      </div>
    </div>
  );
}
