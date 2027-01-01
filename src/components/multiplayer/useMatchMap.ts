import { useState } from 'react';

import type { IMatchDraft } from '@/lib/multiplayer/client/matchDraft';
import type { IImportedBoard } from '@/types/encounter';

import {
  type IMapKindChoice,
  type MapKind,
  NO_BOARD,
  useMapKind,
  WAITING_FOR_MAP,
} from '@/components/gameplay/mapPicker/mapKinds';
import { hasTwoSides } from '@/types/multiplayer/Lobby';

export interface IMatchMap extends IMapKindChoice {
  /** Generated maps are made for two sides; for more they are off. */
  readonly twoSides: boolean;
  /** The loaded board; a generated map in the draft is none. */
  readonly board?: IImportedBoard;
  /** Why the match cannot be created on this map, or not yet. */
  readonly reason?: string;
  /** Takes what the generated map is waiting for. */
  readonly onDrawn: (reason: string | undefined) => void;
}

/** The kind of map of the match being set up. */
export function useMatchMap(
  draft: IMatchDraft,
  onChange: (patch: Partial<IMatchDraft>) => void,
): IMatchMap {
  const { board, origin, mapRadius, layout } = draft;
  const stored: MapKind = !board ? 'preset' : origin ? 'generated' : 'board';
  const loaded = stored === 'board' ? board : undefined;
  const choice = useMapKind({
    id: 'draft',
    stored,
    radius: mapRadius,
    loaded,
    // The radius typed for the presets stays in the draft beside a board.
    save: (next) =>
      onChange({
        board: next.board ?? undefined,
        origin: undefined,
        place: undefined,
      }),
  });
  // Until the picker has loaded and looked at the map, nothing is known of it.
  const [drawn, setDrawn] = useState<string | undefined>(WAITING_FOR_MAP);
  const twoSides = hasTwoSides(layout);
  const kind =
    choice.kind === 'generated' && !twoSides ? 'preset' : choice.kind;
  return {
    ...choice,
    kind,
    choose: (next) => {
      if (next !== kind && (next !== 'generated' || twoSides))
        choice.choose(next);
    },
    twoSides,
    board: loaded,
    reason:
      kind === 'generated'
        ? drawn
        : kind === 'board' && !loaded
          ? NO_BOARD
          : undefined,
    onDrawn: setDrawn,
  };
}
