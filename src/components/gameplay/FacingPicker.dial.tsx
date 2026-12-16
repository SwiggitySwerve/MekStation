/**
 * Dial layout of the facing picker for projected map views. Each of the six
 * canonical facings sits on a ring at the screen heading its miniature will
 * show, its arrow points the same way, and the centre mark repeats the
 * chosen heading. Names and values stay the world compass ones.
 *
 * @spec openspec/specs/tactical-map-interface/spec.md
 */
import React from 'react';

import type { Facing } from '@/types/gameplay';

import {
  FACING_ARROW_PATHS,
  FACING_LABELS,
  FACING_ORDER,
} from './FacingPicker.model';

export interface FacingDialProps {
  readonly selected: Facing | null;
  readonly onSelect: (facing: Facing) => void;
  /** Degrees clockwise from screen up for each facing in this view. */
  readonly headingFor: (facing: Facing) => number;
  readonly className?: string;
}

// Coarse pointers keep 44px targets; fine pointers get a compact dial. The
// ring radius keeps neighbouring buttons (60 degrees apart, chord = radius)
// from touching at either size.
const DIAL_CLASS =
  'relative size-36 shrink-0 [--facing-dial-radius:50px] pointer-fine:size-30 pointer-fine:[--facing-dial-radius:42px]';

const BUTTON_CLASS =
  'absolute flex size-11 -translate-x-1/2 -translate-y-1/2 flex-col items-center justify-center gap-px rounded-full text-[10px] leading-none font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tactical-primary/70 pointer-fine:size-9';

const IDLE_CLASS =
  'cursor-pointer bg-tactical-surface-raised text-tactical-text-secondary ring-1 ring-inset ring-tactical-border hover:bg-tactical-surface-hover hover:text-tactical-text-strong';

const SELECTED_CLASS =
  'bg-tactical-primary/25 text-tactical-text-strong ring-2 ring-inset ring-tactical-primary';

function screenHeading(
  headingFor: (facing: Facing) => number,
  facing: Facing,
): number {
  return Math.round(headingFor(facing)) % 360;
}

function HeadingMark({
  selected,
  heading,
}: {
  readonly selected: Facing | null;
  readonly heading: number | null;
}): React.ReactElement {
  return (
    <span
      aria-hidden="true"
      data-testid="facing-picker-heading-mark"
      data-heading={heading ?? undefined}
      data-facing={selected ?? undefined}
      className="pointer-events-none absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2"
    >
      <svg viewBox="-24 -24 48 48" className="size-12 pointer-fine:size-10">
        <circle
          r="13"
          className="fill-tactical-surface stroke-tactical-border-strong"
          strokeWidth="1.5"
        />
        {heading === null ? (
          <circle r="2.5" className="fill-tactical-text-muted" />
        ) : (
          <g transform={`rotate(${heading})`}>
            <path
              d="M0 -22 L7 -9 L0 -12 L-7 -9 Z"
              className="fill-tactical-primary"
            />
            <path
              d="M0 6 V-12"
              className="stroke-tactical-primary"
              strokeWidth="2.5"
              strokeLinecap="round"
            />
          </g>
        )}
      </svg>
    </span>
  );
}

export function FacingDial({
  selected,
  onSelect,
  headingFor,
  className = '',
}: FacingDialProps): React.ReactElement {
  return (
    <div
      className={`${DIAL_CLASS} ${className}`}
      role="group"
      aria-label="Facing direction"
      data-testid="facing-picker"
      data-layout="dial"
    >
      <HeadingMark
        selected={selected}
        heading={selected === null ? null : screenHeading(headingFor, selected)}
      />
      {FACING_ORDER.map((facing) => {
        const heading = screenHeading(headingFor, facing);
        const radians = (heading * Math.PI) / 180;
        const isSelected = selected === facing;
        return (
          <button
            key={facing}
            type="button"
            onClick={() => onSelect(facing)}
            aria-label={FACING_LABELS[facing]}
            aria-pressed={isSelected}
            data-testid={`facing-${facing}`}
            data-screen-heading={heading}
            className={`${BUTTON_CLASS} ${isSelected ? SELECTED_CLASS : IDLE_CLASS}`}
            style={{
              left: `calc(50% + ${Math.sin(radians).toFixed(4)} * var(--facing-dial-radius))`,
              top: `calc(50% - ${Math.cos(radians).toFixed(4)} * var(--facing-dial-radius))`,
            }}
          >
            <svg
              viewBox="0 0 24 24"
              aria-hidden="true"
              data-facing-arrow
              className="size-4 fill-none stroke-current pointer-fine:size-3.5"
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeLinejoin="round"
              style={{ transform: `rotate(${heading}deg)` }}
            >
              <path d={FACING_ARROW_PATHS.north} />
            </svg>
            <span>{FACING_LABELS[facing]}</span>
          </button>
        );
      })}
    </div>
  );
}
