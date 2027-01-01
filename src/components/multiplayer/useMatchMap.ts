import { useState } from 'react';

import {
  type IMapKindChoice,
  type MapKind,
  NO_BOARD,
  useMapKind,
  WAITING_FOR_MAP,
} from '@/components/gameplay/mapPicker/mapKinds';
import {
  type IMatchDraft,
  playedBoard,
} from '@/lib/multiplayer/client/matchDraft';
import { hasTwoSides } from '@/types/multiplayer/Lobby';

export interface IMatchMap extends IMapKindChoice {
  /** Generated maps are made for two sides; for more they are off. */
  readonly twoSides: boolean;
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
  const choice = useMapKind({
    id: 'draft',
    stored,
    radius: mapRadius,
    loaded: stored === 'board' ? board : undefined,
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
    reason:
      kind === 'generated'
        ? drawn
        : kind === 'board' && (stored !== 'board' || !playedBoard(draft))
          ? NO_BOARD
          : undefined,
    onDrawn: setDrawn,
  };
}
