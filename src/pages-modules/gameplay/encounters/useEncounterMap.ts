import type { IImportedBoard, IMapConfiguration } from '@/types/encounter';
import type { EncounterMission } from '@/types/scenario/BattleMission';

/**
 * The map of an encounter as its page offers it: a preset, a generated map or a
 * loaded board.
 */
import {
  type IMapKindChoice,
  type MapKind,
  NO_BOARD,
  useMapKind,
} from '@/components/gameplay/mapPicker/mapKinds';
import {
  type IGeneratedMap,
  useGeneratedMap,
  useOwnOrigin,
} from '@/components/gameplay/mapPicker/useGeneratedMap';

export interface IEncounterMap extends IGeneratedMap, IMapKindChoice {
  /** The loaded board fought on. */
  readonly board?: IImportedBoard;
  /** The battle is on a generated map. */
  readonly isGenerated: boolean;
}

export function useEncounterMap({
  encounterId,
  config,
  hidden,
  mission,
  isEnabled,
  isSaving,
  save,
}: {
  readonly encounterId: string | undefined;
  /** With the choices that are not stored yet. */
  readonly config: IMapConfiguration | undefined;
  /** The sides may not see each other. */
  readonly hidden: boolean;
  readonly mission: EncounterMission | undefined;
  readonly isEnabled: boolean;
  readonly isSaving: boolean;
  readonly save: (next: Partial<IMapConfiguration>) => void;
}): IEncounterMap {
  const own = useOwnOrigin(config ?? {});
  const stored: MapKind = own
    ? 'generated'
    : config?.board || config?.boardError
      ? 'board'
      : 'preset';
  const board = (stored === 'board' && config?.board) || undefined;
  const choice = useMapKind({
    id: encounterId,
    stored,
    radius: config?.radius,
    loaded: board,
    isSaving,
    save,
  });
  const generated = useGeneratedMap({
    id: encounterId,
    config,
    own,
    hidden,
    mission,
    isEnabled,
    isShown: choice.kind === 'generated',
    isSaving,
    save,
  });
  const lacksBoard =
    isEnabled && choice.kind === 'board' && stored !== 'board' && !isSaving;
  return {
    ...generated,
    ...choice,
    board,
    isGenerated: isEnabled ? choice.kind === 'generated' : !!own,
    reason: lacksBoard ? NO_BOARD : generated.reason,
  };
}
