/**
 * FacingPicker
 *
 * Per `add-combat-phase-ui-flows`: six-way facing chooser shown after
 * the player picks a destination hex. Each button selects one of the
 * six hex facings (N, NE, SE, S, SW, NW). Clicking a button calls
 * `onSelect(facing)` so the parent can stash it on the in-progress
 * `plannedMovement` plan.
 *
 * Layout: arranged in a 3-column rosette so the spatial relation to a
 * hex is visually obvious (top row = N facings; bottom row = S
 * facings).
 */

import React from 'react';

import { SvgIcon } from '@/components/ui/SvgIcon';
import { Facing } from '@/types/gameplay';

import { FacingDial } from './FacingPicker.dial';
import { FACING_ARROW_PATHS, FACING_LABELS } from './FacingPicker.model';

export interface FacingPickerProps {
  /** Currently selected facing (highlighted) */
  selected: Facing | null;
  /** Callback fired when a facing is picked */
  onSelect: (facing: Facing) => void;
  /** Optional className */
  className?: string;
  /**
   * Screen heading (degrees clockwise from screen up) of each facing in the
   * current view. When given, the picker becomes a dial whose arrows point
   * where the miniature will face; the six choices stay canonical.
   */
  headingFor?: (facing: Facing) => number;
}

interface FacingButtonProps {
  facing: Facing;
  label: string;
  arrow:
    | 'north'
    | 'northwest'
    | 'northeast'
    | 'southwest'
    | 'southeast'
    | 'south';
  selected: boolean;
  onClick: () => void;
}

function FacingButton({
  facing,
  label,
  arrow,
  selected,
  onClick,
}: FacingButtonProps): React.ReactElement {
  const baseClasses =
    'flex min-h-[44px] min-w-[44px] flex-col items-center justify-center rounded font-medium transition-colors focus:outline-none focus:ring-2 focus:ring-offset-2';
  const stateClasses = selected
    ? 'bg-blue-600 text-white focus:ring-blue-500'
    : 'bg-surface-raised text-text-theme-primary hover:bg-surface-deep focus:ring-border-theme cursor-pointer';

  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      aria-pressed={selected}
      data-testid={`facing-${facing}`}
      className={`${baseClasses} ${stateClasses}`}
    >
      <SvgIcon size="control" aria-hidden="true">
        <path d={FACING_ARROW_PATHS[arrow]} />
      </SvgIcon>
      <span className="text-xs">{label}</span>
    </button>
  );
}

export function FacingPicker({
  selected,
  onSelect,
  className = '',
  headingFor,
}: FacingPickerProps): React.ReactElement {
  if (headingFor) {
    return (
      <FacingDial
        selected={selected}
        onSelect={onSelect}
        headingFor={headingFor}
        className={className}
      />
    );
  }
  // Layout reasoning: 3-column grid lets us anchor N at top-center,
  // S at bottom-center, with NE/SE/NW/SW on the diagonal corners. This
  // mirrors a hex's actual six-edge geometry (flat-top hexes used by
  // the engine — see HexGridInterfaces).
  return (
    <div
      className={`grid w-fit grid-cols-3 gap-1 ${className}`}
      role="group"
      aria-label="Facing direction"
      data-testid="facing-picker"
      data-layout="grid"
    >
      <div />
      <FacingButton
        facing={Facing.North}
        label={FACING_LABELS[Facing.North]}
        arrow="north"
        selected={selected === Facing.North}
        onClick={() => onSelect(Facing.North)}
      />
      <div />
      <FacingButton
        facing={Facing.Northwest}
        label={FACING_LABELS[Facing.Northwest]}
        arrow="northwest"
        selected={selected === Facing.Northwest}
        onClick={() => onSelect(Facing.Northwest)}
      />
      <div />
      <FacingButton
        facing={Facing.Northeast}
        label={FACING_LABELS[Facing.Northeast]}
        arrow="northeast"
        selected={selected === Facing.Northeast}
        onClick={() => onSelect(Facing.Northeast)}
      />
      <FacingButton
        facing={Facing.Southwest}
        label={FACING_LABELS[Facing.Southwest]}
        arrow="southwest"
        selected={selected === Facing.Southwest}
        onClick={() => onSelect(Facing.Southwest)}
      />
      <div />
      <FacingButton
        facing={Facing.Southeast}
        label={FACING_LABELS[Facing.Southeast]}
        arrow="southeast"
        selected={selected === Facing.Southeast}
        onClick={() => onSelect(Facing.Southeast)}
      />
      <div />
      <FacingButton
        facing={Facing.South}
        label={FACING_LABELS[Facing.South]}
        arrow="south"
        selected={selected === Facing.South}
        onClick={() => onSelect(Facing.South)}
      />
      <div />
    </div>
  );
}

export default FacingPicker;
