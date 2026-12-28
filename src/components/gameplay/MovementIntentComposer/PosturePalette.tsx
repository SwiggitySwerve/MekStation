/**
 * PosturePalette (change `tactical-movement-intent-composer`, phase 4,
 * tactical-movement-intent capability, task 4.2).
 *
 * Renders the Posture Actions legal for the unit's current state (Stand Up,
 * Careful Stand, Go Prone, Hull Down, Evade where legal), each labeled with its
 * rules-derived MP cost. Actions that Live Intersection marks unaffordable
 * render disabled with a NON-COLOR-ONLY disabled encoding (a "blocked" glyph +
 * text alongside the dimmed style), satisfying the spec's a11y requirement.
 * Illegal-for-state actions are never rendered (the source already filtered
 * them out).
 *
 * Adding a posture calls `onAddPosture(action, mpCost)` — the store reducer
 * takes the rules-derived cost from the caller; the palette never derives cost.
 */

import React from 'react';

import type { PostureActionType } from '@/types/gameplay';

import { AppIcon } from '@/components/ui/AppIcon';

import type { IPosturePaletteEntry } from './composer.types';

import { useBattleSurface } from '../compactBattle/BattleSurface';
import { WALK_BACKWARDS_LABEL } from '../movementTypeLabels';

export interface PosturePaletteProps {
  readonly entries: readonly IPosturePaletteEntry[];
  /** Posture actions already present in the current draft (shown chosen & toggleable). */
  readonly draftedActions?: ReadonlySet<PostureActionType>;
  readonly onAddPosture: (action: PostureActionType, mpCost: number) => void;
  /** Takes a drafted posture back when pressed again. */
  readonly onDropPosture?: (action: PostureActionType) => void;
  /** Takes a drafted turn while prone back; left out when none is drafted. */
  readonly onDropProneTurn?: () => void;
  /** The move being composed goes backwards. */
  readonly backward?: boolean;
  /** Left out for a unit that cannot walk backwards. */
  readonly onBackward?: (backward: boolean) => void;
}

/**
 * Pointer users get a compact 32px chip: the dock row budgets ~120-155px in
 * total. Coarse pointers keep the 44px touch target.
 */
const CHIP =
  'focus-visible:ring-tactical-primary flex min-h-11 items-center gap-1.5 rounded-md border px-2.5 text-xs font-medium whitespace-nowrap transition-colors focus-visible:ring-2 focus-visible:outline-none pointer-fine:min-h-8';
const CHIP_READY =
  'border-tactical-border bg-tactical-surface-raised text-tactical-text hover:border-tactical-primary/60 hover:bg-tactical-surface-hover cursor-pointer';
const CHIP_CHOSEN =
  'border-tactical-primary bg-tactical-primary/10 text-tactical-text-strong cursor-pointer';

/** A turn while prone costs what the facing picked next costs. */
export function posturePrice(entry: IPosturePaletteEntry): string {
  return entry.action === 'TURN_PRONE'
    ? '1 MP per hexside'
    : `${entry.mpCost} MP`;
}

function BackwardButton({
  backward,
  onBackward,
}: {
  readonly backward: boolean;
  readonly onBackward: (backward: boolean) => void;
}): React.ReactElement {
  const compact = useBattleSurface() !== null;
  return (
    <button
      type="button"
      aria-pressed={backward}
      onClick={() => onBackward(!backward)}
      data-testid="walk-backwards"
      className={`${CHIP} ${compact ? 'grow justify-center' : ''} ${backward ? CHIP_CHOSEN : CHIP_READY}`}
    >
      {backward && (
        <AppIcon name="check" size="inline" className="text-tactical-primary" />
      )}
      {WALK_BACKWARDS_LABEL}
    </button>
  );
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
  const compact = useBattleSurface() !== null;
  const chosen = onDrop !== undefined;
  const disabled = entry.disabled && !chosen;
  // Its price depends on the facing picked next.
  const turn = entry.action === 'TURN_PRONE';
  const reasonId = disabled
    ? `posture-disabled-reason-${entry.action}`
    : undefined;

  return (
    <div className={`relative flex flex-col gap-0.5 ${compact ? 'grow' : ''}`}>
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
        aria-pressed={chosen ? true : turn ? false : undefined}
        aria-describedby={reasonId}
        // Pointer users get the real reason too (keyboard/AT get aria-label
        // and the described-by reason).
        title={disabled ? entry.disabledReason : undefined}
        aria-label={`${entry.label}, ${posturePrice(entry)}${
          disabled ? ` (unavailable: ${entry.disabledReason ?? ''})` : ''
        }`}
        className={`${CHIP} ${compact ? 'grow justify-center' : ''} ${
          disabled
            ? 'border-tactical-border/60 text-tactical-text-muted decoration-tactical-text-muted/50 cursor-not-allowed bg-transparent line-through'
            : chosen
              ? CHIP_CHOSEN
              : CHIP_READY
        }`}
      >
        {chosen && (
          <AppIcon
            name="check"
            size="inline"
            className="text-tactical-primary"
          />
        )}
        {disabled && (
          // Non-color-only disabled encoding: a blocked glyph so the disabled
          // state is distinguishable without relying on the dimmed hue alone.
          <span aria-hidden="true" data-posture-disabled-glyph="true">
            <AppIcon name="unavailable" size="inline" />
          </span>
        )}
        <span className="flex flex-col leading-4">
          {entry.label}
          {turn && (
            <span className="text-tactical-text-muted">
              {posturePrice(entry)}
            </span>
          )}
        </span>
        {!turn && (
          <span className="text-tactical-text-muted tabular-nums">
            {entry.mpCost}
            {!compact && ' MP'}
          </span>
        )}
        {!compact && entry.hotkey && (
          <kbd className="border-tactical-border-strong/60 text-tactical-text-secondary rounded border px-1 font-mono text-[10px] leading-4">
            {entry.hotkey}
          </kbd>
        )}
      </button>
      {disabled && entry.disabledReason && (
        <span
          id={reasonId}
          className="text-tactical-text-muted text-[11px] leading-4"
        >
          {entry.disabledReason}
        </span>
      )}
    </div>
  );
}

export function PosturePalette({
  entries,
  draftedActions,
  onAddPosture,
  onDropPosture,
  onDropProneTurn,
  backward = false,
  onBackward,
}: PosturePaletteProps): React.ReactElement {
  const compact = useBattleSurface() !== null;
  // A turn while prone is the whole move: nothing else fits beside it.
  const offered = onDropProneTurn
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
      {/* Bounded to two chip rows in the dock: a unit with every posture legal
          scrolls here instead of growing the dock and pushing the board
          offscreen. The compact tool panel floats and shows them all. */}
      <div
        className={`flex flex-wrap content-start gap-1.5 ${
          compact
            ? 'items-stretch'
            : 'max-h-[5.875rem] items-center overflow-y-auto pointer-fine:max-h-[4.5rem]'
        }`}
        data-testid="movement-posture-palette-list"
      >
        {onBackward && !onDropProneTurn && (
          <BackwardButton backward={backward} onBackward={onBackward} />
        )}
        {entries.length === 0 && !onBackward && (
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
            onDrop={
              entry.action === 'TURN_PRONE'
                ? onDropProneTurn
                : onDropPosture && draftedActions?.has(entry.action)
                  ? () => onDropPosture(entry.action)
                  : undefined
            }
          />
        ))}
      </div>
    </div>
  );
}
