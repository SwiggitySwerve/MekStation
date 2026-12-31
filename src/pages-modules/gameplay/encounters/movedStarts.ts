import type { IImportedBoard, IMapConfiguration } from '@/types/encounter';
import type { EncounterMission } from '@/types/scenario/BattleMission';

import { movedStartsBoard } from '@/lib/campaign/encounter/missionBoard';

import type { EncounterEdit } from './useEncounterEdits';

/** Whether each stored board belongs to a battle that hides the sides. */
const hiddenFor = new WeakMap<IImportedBoard, boolean>();

/**
 * `edit` with its generated map made anew when the board it carries was stored
 * with the other start rows, and what to tell the player about that map. An
 * edit made while another is stored still carries the board from before both.
 */
export async function withMovedStarts(
  edit: EncounterEdit,
  stored: IMapConfiguration,
  mission: EncounterMission | undefined,
): Promise<{ readonly edit: EncounterEdit; readonly note?: string }> {
  if (stored.board) hiddenFor.set(stored.board, !!stored.hiddenInformation);
  const { mapConfig } = edit;
  const hidden = !!mapConfig?.hiddenInformation;
  if (
    !mapConfig?.board ||
    (hiddenFor.get(mapConfig.board) ?? hidden) === hidden
  )
    return { edit };
  const made = await movedStartsBoard(mapConfig, { hidden, mission });
  if (!made) return { edit };
  if ('failed' in made) return { edit, note: made.failed };
  const { board, origin, changed: note } = made;
  return {
    edit: { ...edit, mapConfig: { ...mapConfig, board, origin } },
    note,
  };
}
