/**
 * On a live board the camera-relative facing hex turns the selected unit at
 * its last waypoint or in place. Standalone maps keep the facing picker.
 */

import React, { useState } from 'react';

import type { Facing, IHexCoordinate } from '@/types/gameplay';

import { FacingPicker } from '@/components/gameplay/FacingPicker';
import { useFacingHeading } from '@/components/gameplay/FacingPicker.dial';
import { FACING_LABELS } from '@/components/gameplay/FacingPicker.model';

import { useBattleSurface } from '../compactBattle/BattleSurface';
import { CompactFacingBubble } from './FacingPickerOverlay.compact';

export interface FacingPickerOverlayProps {
  /** The unit's current hex or the last waypoint. */
  readonly anchorHex: IHexCoordinate;
  readonly inPlace?: boolean;
  /** The drafted turn of a unit that stays prone. */
  readonly proneTurn?: IProneTurnDraft;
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
  'pointer-events-auto absolute right-4 bottom-20 z-10 flex flex-col gap-1.5 max-md:right-2 max-md:p-1 rounded-xl border border-tactical-border bg-tactical-surface/92 p-2 text-xs text-tactical-text shadow-lg shadow-black/40 backdrop-blur-sm lg:right-[calc(var(--tactical-tray-width,0px)+14rem)] lg:bottom-4';

interface IProneTurnDraft {
  /** 0 before a facing is picked. */
  readonly mp: number;
  readonly speedChosen: boolean;
  readonly onCancel: () => void;
}

/** The price of the turn and the step still missing before it locks in. */
function proneTurnNote({ mp, speedChosen }: IProneTurnDraft): string {
  if (mp === 0) return 'Choose a facing';
  return speedChosen ? `${mp} MP` : `${mp} MP. Choose a speed`;
}

function anchorKey(hex: IHexCoordinate): string {
  return `${hex.q},${hex.r}`;
}

export function FacingPickerOverlay({
  anchorHex,
  inPlace = false,
  proneTurn,
  onSelect,
  selected: liveSelected,
}: FacingPickerOverlayProps): React.ReactElement {
  const surface = useBattleSurface();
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

  const { projected, headingFor } = useFacingHeading();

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

  if (surface && selected != null) {
    return (
      <CompactFacingBubble
        anchorKey={key}
        label={
          proneTurn
            ? 'Turn While Prone'
            : inPlace
              ? 'Turn in place'
              : 'Final facing'
        }
        note={proneTurn && proneTurnNote(proneTurn)}
        onCancel={() => {
          proneTurn?.onCancel();
          if (surface.turning) surface.toggleTurning?.();
        }}
        selected={selected}
        onSelect={handleSelect}
        turning={surface.turning}
        toggleTurning={surface.toggleTurning}
      />
    );
  }
  return (
    <div
      className={OVERLAY_CLASS}
      data-testid="facing-picker-overlay"
      data-anchor-hex={key}
      data-projection={projected ? 'tabletop' : 'flat'}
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
          headingFor={projected ? headingFor : undefined}
        />
      )}
    </div>
  );
}
