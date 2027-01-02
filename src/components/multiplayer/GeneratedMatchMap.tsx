/**
 * The generated map of a match being set up. In a file of its own, because it
 * brings the generator and the map picker: the form loads it when it is chosen.
 */
import { useLayoutEffect } from 'react';

import type { IMatchDraft } from '@/lib/multiplayer/client/matchDraft';

import { GeneratedMapChoice } from '@/components/gameplay/mapPicker/GeneratedMapChoice';
import {
  useGeneratedMap,
  useOwnOrigin,
} from '@/components/gameplay/mapPicker/useGeneratedMap';
import {
  hiddenInformationOf,
  hidesInformation,
} from '@/utils/gameplay/hiddenInformation';

import { objectiveConfig } from './matchObjective';

export function GeneratedMatchMap({
  draft,
  onChange,
  isShown,
  disabled,
  onDrawn,
}: {
  readonly draft: IMatchDraft;
  readonly onChange: (patch: Partial<IMatchDraft>) => void;
  /** Another kind of map is chosen: the choices wait here, and none is made. */
  readonly isShown: boolean;
  readonly disabled: boolean;
  readonly onDrawn: (reason: string | undefined) => void;
}): React.ReactElement | null {
  const { board, origin, place, mapRadius } = draft;
  const map = useGeneratedMap({
    id: 'draft',
    config: { radius: board?.radius ?? mapRadius, board, origin, place },
    own: useOwnOrigin({ board, origin }),
    hidden: hidesInformation(draft),
    mission: objectiveConfig(draft).mission,
    isShown,
    save: (next) =>
      onChange({
        board: next.board ?? undefined,
        origin: next.origin ?? undefined,
        place: next.place ?? undefined,
      }),
  });
  const { reason } = map;
  // Before the next click: a match is not created on a map that is being drawn.
  useLayoutEffect(() => onDrawn(reason), [onDrawn, reason]);
  if (!isShown) return null;
  return (
    <GeneratedMapChoice
      map={map}
      disabled={disabled}
      // The units come later, so the map marks the rows the sides start in.
      battle={{
        serverStarts: 'compass',
        hiddenInformation: hiddenInformationOf(draft.hiddenInformation ?? '')
          .fogDetail,
      }}
    />
  );
}
