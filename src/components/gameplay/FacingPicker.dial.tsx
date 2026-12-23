/**
 * Dial layout of the facing picker for projected map views. Each of the six
 * canonical facings sits on a ring at the screen heading its miniature will
 * show, its arrow points the same way, and the centre mark repeats the
 * chosen heading. Names and values stay the world compass ones.
 * Standalone network orders use `BareFacingDial`. Live player battles
 * use the same heading on their edge control at every width.
 *
 * @spec openspec/specs/tactical-map-interface/spec.md
 */
import React, { useCallback } from 'react';

import type { Facing } from '@/types/gameplay';

import {
  FACING_ARROW_PATHS,
  FACING_LABELS,
  FACING_ORDER,
} from './FacingPicker.model';
import { useTabletopProjection } from './HexMapDisplay/TabletopContext';
import { tabletopHeadingDegrees } from './HexMapDisplay/tabletopProjection';

interface IFacingHeading {
  /** False on a flat map, where headings are the world compass ones. */
  readonly projected: boolean;
  /** Degrees clockwise from screen up. */
  readonly headingFor: (facing: Facing) => number;
}

/** Local and hosted orders use the map's actual camera heading. */
export function useFacingHeading(): IFacingHeading {
  const rotation = useTabletopProjection()?.rotationStep;
  const headingFor = useCallback(
    (facing: Facing) =>
      rotation === undefined
        ? facing * 60
        : tabletopHeadingDegrees(facing, rotation),
    [rotation],
  );
  return { projected: rotation !== undefined, headingFor };
}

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

// Match the two-line confirmation on desktop. A touch display needs
// room for six separate 44px targets, even at an oblique heading.
const BARE_DIAL_CLASS =
  'relative size-[140px] shrink-0 rounded-full backdrop-blur-[3px] pointer-fine:size-[74px]';
const BARE_BUTTON_CLASS =
  'absolute grid size-11 -translate-x-1/2 -translate-y-1/2 cursor-pointer place-items-center rounded-full bg-transparent p-0! text-tactical-text-strong hover:text-tactical-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tactical-primary pointer-fine:size-6 transition-colors!';
/** Projected directions can be closer than 60 degrees. Keep even the
 * closest pair of button centres at least 24px (44px on touch) apart. */
const BARE_CHEVRON_RADIUS = 31.5 / 76;
const RING_R = 33;
const HEX_R = 21;
const OUTLINE = 'stroke-tactical-surface';

function polar(degrees: number, radius: number): string {
  const radians = (degrees * Math.PI) / 180;
  return `${(Math.sin(radians) * radius).toFixed(2)} ${(-Math.cos(radians) * radius).toFixed(2)}`;
}

/** Hex corners sit halfway between neighbouring facing headings. */
function cornerAfter(headings: readonly number[], index: number): number {
  const from = headings[index];
  const to = headings[(index + 1) % headings.length];
  return from + ((to - from + 360) % 360) / 2;
}

export function BareFacingDial({
  disabled = false,
  describedBy,
  selected,
  onSelect,
  headingFor,
  className = '',
}: FacingDialProps & {
  readonly disabled?: boolean;
  readonly describedBy?: string;
}): React.ReactElement {
  const headings = FACING_ORDER.map((facing) =>
    screenHeading(headingFor, facing),
  );
  const corners = headings.map((_, index) => cornerAfter(headings, index));
  const hexPath = `M${corners.map((c) => polar(c, HEX_R)).join(' L')} Z`;
  const selectedIndex = selected === null ? -1 : FACING_ORDER.indexOf(selected);
  const selectedHeading = selectedIndex < 0 ? null : headings[selectedIndex];
  return (
    <div
      className={`${BARE_DIAL_CLASS} ${className}`}
      role="group"
      aria-label="Facing direction"
      data-testid="facing-picker"
      data-layout="bare-dial"
    >
      <svg
        viewBox="-38 -38 76 76"
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 size-full overflow-visible"
      >
        <circle r={RING_R} fill="none" className={OUTLINE} strokeWidth="3.5" />
        <circle
          r={RING_R}
          fill="none"
          className="stroke-tactical-text-strong"
          strokeWidth="1.25"
          data-testid="facing-dial-ring"
        />
        <path
          d={hexPath}
          fill="none"
          className={OUTLINE}
          strokeWidth="3"
          strokeLinejoin="round"
        />
        <path
          d={hexPath}
          fill="none"
          className="stroke-tactical-text-secondary"
          strokeWidth="1"
          strokeLinejoin="round"
          data-testid="facing-dial-hex"
        />
        {selectedIndex >= 0 && (
          <path
            d={`M${polar(corners[(selectedIndex + 5) % 6], HEX_R)} L${polar(corners[selectedIndex], HEX_R)}`}
            className="stroke-tactical-primary"
            strokeWidth="3.25"
            strokeLinecap="round"
            data-testid="facing-dial-hex-edge"
            data-facing={selected ?? undefined}
          />
        )}
        <g
          data-testid="facing-picker-heading-mark"
          data-heading={selectedHeading ?? undefined}
          data-facing={selected ?? undefined}
        >
          <text
            data-testid="facing-picker-selection"
            textAnchor="middle"
            dominantBaseline="central"
            fontSize="15"
            fontWeight="800"
            strokeWidth="3"
            strokeLinejoin="round"
            paintOrder="stroke"
            className={`fill-tactical-primary ${OUTLINE}`}
          >
            {selected === null ? '' : FACING_LABELS[selected]}
          </text>
        </g>
      </svg>
      {FACING_ORDER.map((facing, index) => {
        const heading = headings[index];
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
            title={`Face ${FACING_LABELS[facing]}`}
            disabled={disabled}
            aria-describedby={describedBy}
            className={BARE_BUTTON_CLASS}
            style={{
              left: `${(50 + Math.sin(radians) * BARE_CHEVRON_RADIUS * 100).toFixed(3)}%`,
              top: `${(50 - Math.cos(radians) * BARE_CHEVRON_RADIUS * 100).toFixed(3)}%`,
            }}
          >
            <svg
              viewBox="-6 -6 12 12"
              aria-hidden="true"
              data-facing-arrow
              data-shape={isSelected ? 'wedge' : 'chevron'}
              className="size-5 overflow-visible pointer-fine:size-3.5"
              strokeLinejoin="round"
              strokeLinecap="round"
              style={{ transform: `rotate(${heading}deg)` }}
            >
              {isSelected ? (
                <path
                  d="M0 -5.5 L5 3.5 L-5 3.5 Z"
                  className={`fill-tactical-primary ${OUTLINE}`}
                  strokeWidth="1.5"
                  paintOrder="stroke"
                />
              ) : (
                <>
                  <path
                    d="M-4 2 L0 -2 L4 2"
                    fill="none"
                    className={OUTLINE}
                    strokeWidth="3.5"
                  />
                  <path
                    d="M-4 2 L0 -2 L4 2"
                    fill="none"
                    className="stroke-current"
                    strokeWidth="1.6"
                  />
                </>
              )}
            </svg>
          </button>
        );
      })}
    </div>
  );
}
