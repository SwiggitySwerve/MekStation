/**
 * The camera-relative facing hex turns the selected unit at its last waypoint
 * or in place.
 */

import React from 'react';

import type { Facing, IHexCoordinate } from '@/types/gameplay';

import { coordToKey } from '@/utils/gameplay/hexMath';

import type { IMovementSteps } from '../battleMovement/useIntentComposerMap';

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
  /** One hex forward or backward. */
  readonly steps?: IMovementSteps;
  /**
   * The composed intent's live final facing, so store resets (append, pop,
   * commit) show up at once. Null while no unit can be turned.
   */
  readonly selected: Facing | null;
}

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

export function FacingPickerOverlay({
  anchorHex,
  inPlace = false,
  proneTurn,
  onSelect,
  steps,
  selected,
}: FacingPickerOverlayProps): React.ReactElement | null {
  const surface = useBattleSurface();
  if (selected === null) return null;
  return (
    <CompactFacingBubble
      anchorKey={coordToKey(anchorHex)}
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
        if (surface?.turning) surface.toggleTurning?.();
      }}
      selected={selected}
      onSelect={onSelect}
      steps={steps}
      padInPlace={surface?.padInPlace}
      turning={surface?.turning}
      toggleTurning={surface?.toggleTurning}
    />
  );
}
