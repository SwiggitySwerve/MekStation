/**
 * FacingPickerOverlay
 *
 * Pick a final facing at the current hex or the last waypoint. Opening the
 * in-place picker does not change the draft, and only Lock In commits it.
 *
 * The picker is a real control, so it renders as an absolutely-positioned HTML
 * panel on the map — anchored bottom-right (clear of the bottom-left MP legend,
 * the camera toolbar and the desktop tray). Outside Tabletop it reuses the shared `FacingPicker` grid
 * unchanged. In the tabletop view it becomes a dial whose arrows point the way
 * the miniature will face on screen, derived from the map's projection; the
 * six choices, their names and `onSelect` values stay canonical.
 *
 * @spec openspec/specs/tactical-map-interface/spec.md
 */

import React, { useCallback, useState } from 'react';

import type { Facing, IHexCoordinate } from '@/types/gameplay';

import { FacingPicker } from '@/components/gameplay/FacingPicker';
import { FACING_LABELS } from '@/components/gameplay/FacingPicker.model';
import { useTabletopProjection } from '@/components/gameplay/HexMapDisplay/TabletopContext';
import { tabletopHeadingDegrees } from '@/components/gameplay/HexMapDisplay/tabletopProjection';

export interface FacingPickerOverlayProps {
  /** The unit's current hex or the last waypoint. */
  readonly anchorHex: IHexCoordinate;
  readonly inPlace?: boolean;
  /** Fired when the player picks a facing — feeds `intent.finalFacing`. */
  readonly onSelect: (facing: Facing) => void;
  /**
   * The composed intent's live final facing. When given it is shown as the
   * selection, so store resets (append, pop, commit) show up at once. When
   * omitted the overlay remembers the player's pick for the current anchor.
   */
  readonly selected?: Facing | null;
}

// Phones: above the bottom camera row. `lg`: left of the camera column (up
// to 14rem wide with layer names), itself left of the tactical tray.
const OVERLAY_CLASS =
  'pointer-events-auto absolute right-4 bottom-20 z-10 flex flex-col gap-1.5 rounded-xl border border-tactical-border bg-tactical-surface/92 p-2 text-xs text-tactical-text shadow-lg shadow-black/40 backdrop-blur-sm lg:right-[calc(var(--tactical-tray-width,0px)+14rem)] lg:bottom-4';

function anchorKey(hex: IHexCoordinate): string {
  return `${hex.q},${hex.r}`;
}

export function FacingPickerOverlay({
  anchorHex,
  inPlace = false,
  onSelect,
  selected: liveSelected,
}: FacingPickerOverlayProps): React.ReactElement {
  const key = anchorKey(anchorHex);
  const [turnOpen, setTurnOpen] = useState(false);
  // A pick belongs to one last waypoint: moving the anchor (append / pop)
  // resets the composed facing, so the remembered pick no longer applies.
  const [pick, setPick] = useState<{ anchor: string; facing: Facing } | null>(
    null,
  );
  const selected =
    liveSelected !== undefined
      ? liveSelected
      : pick?.anchor === key
        ? pick.facing
        : null;

  const projection = useTabletopProjection();
  const rotationStep = projection?.rotationStep;
  const headingFor = useCallback(
    (facing: Facing) => tabletopHeadingDegrees(facing, rotationStep ?? 0),
    [rotationStep],
  );

  const handleSelect = (facing: Facing): void => {
    setPick({ anchor: key, facing });
    onSelect(facing);
  };

  const heading = (
    <span
      className="text-tactical-primary font-semibold tabular-nums"
      data-testid="facing-picker-selection"
    >
      {selected === null ? '' : FACING_LABELS[selected]}
    </span>
  );

  return (
    <div
      className={OVERLAY_CLASS}
      data-testid="facing-picker-overlay"
      data-anchor-hex={key}
      data-projection={projection ? 'tabletop' : 'flat'}
    >
      {inPlace ? (
        <button
          type="button"
          className="text-tactical-text-strong hover:bg-tactical-surface-raised flex min-h-11 items-center justify-between gap-2 rounded-lg px-2! text-xs font-semibold"
          aria-expanded={turnOpen}
          data-testid="turn-in-place-toggle"
          onClick={() => setTurnOpen((open) => !open)}
        >
          Turn in place {heading}
          <span aria-hidden="true">{turnOpen ? '−' : '+'}</span>
        </button>
      ) : (
        <div className="flex items-baseline justify-between gap-2">
          <span className="text-tactical-text-strong font-semibold">
            Final facing
          </span>
          {heading}
        </div>
      )}
      {(!inPlace || turnOpen) && (
        <FacingPicker
          selected={selected}
          onSelect={handleSelect}
          headingFor={projection ? headingFor : undefined}
        />
      )}
    </div>
  );
}

export default FacingPickerOverlay;
