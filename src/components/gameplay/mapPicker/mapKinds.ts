/**
 * The kinds of map a page offers, and which one it shows. In a file of its own,
 * so that a page can offer them without loading the map generator.
 */
import { useState } from 'react';

import type { IImportedBoard, IMapConfiguration } from '@/types/encounter';

import { nearestHexagon } from '@/utils/gameplay/mapRadii';

export const MAP_KINDS = [
  { id: 'preset', label: 'Preset Maps' },
  { id: 'generated', label: 'Generated Maps' },
  { id: 'board', label: 'Load Board' },
] as const;
export type MapKind = (typeof MAP_KINDS)[number]['id'];

/** Why a battle cannot be launched on the map chosen. */
export const WAITING_FOR_MAP = 'Waiting for the map';
export const NO_MAP = 'This map cannot be fought on.';
export const NO_BOARD = 'Load a board, or choose another map.';
export const MAP_NOT_SAVED = 'The map was not saved.';

/** What the page holds of the choice while it is open, beyond what is stored. */
interface IVisit {
  readonly id?: string;
  /** Absent: the kind of the stored map. */
  readonly kind?: MapKind;
  /** The size the presets had before another kind was chosen. */
  readonly presetRadius?: number;
  /** A loaded board that another kind of map took the place of. */
  readonly aside?: IImportedBoard;
}

export interface IMapKindChoice {
  readonly kind: MapKind;
  readonly choose: (kind: MapKind) => void;
  /** Loads a board, or takes it away for the preset. */
  readonly setBoard: (board: IImportedBoard | null) => void;
  /** The name of a loaded board that comes back with its tab. */
  readonly aside?: string;
}

/**
 * The kind of map chosen for the battle `id`. Choosing presets takes the stored
 * board away; a generated map takes its place once it is made.
 */
export function useMapKind({
  id,
  stored,
  radius,
  loaded,
  isSaving = false,
  save,
}: {
  readonly id: string | undefined;
  readonly stored: MapKind;
  /** Of the stored map; absent: nothing is stored to choose for. */
  readonly radius: number | undefined;
  /** The loaded board that is stored. */
  readonly loaded: IImportedBoard | undefined;
  readonly isSaving?: boolean;
  readonly save: (
    next: Partial<Pick<IMapConfiguration, 'board' | 'radius'>>,
  ) => void;
}): IMapKindChoice {
  const [visit, setVisit] = useState<IVisit>({ id });
  // Another battle on the same page starts anew.
  if (visit.id !== id) setVisit({ id });
  const { aside } = visit;
  // A preset that was not stored leaves the map before it in place.
  const kind =
    visit.kind === 'preset' && !isSaving ? stored : (visit.kind ?? stored);
  const change = (next: Partial<IVisit>) =>
    setVisit((now) => ({ ...now, ...next }));
  return {
    kind,
    choose: (next) => {
      if (next === kind || radius === undefined) return;
      change({
        kind: next,
        aside: next === 'board' ? undefined : (loaded ?? aside),
        ...(kind === 'preset' && { presetRadius: radius }),
      });
      if (next === 'board' && aside)
        save({ board: aside, radius: aside.radius });
      if (next === 'preset' && stored !== 'preset')
        save({
          board: null,
          // The map taken away can have been a long or wide one.
          radius: visit.presetRadius ?? nearestHexagon(radius),
        });
    },
    setBoard: (next) => {
      change(next ? { kind: 'board', aside: undefined } : { kind: 'preset' });
      save(next ? { board: next, radius: next.radius } : { board: null });
    },
    aside: kind === 'board' ? undefined : aside?.name,
  };
}
