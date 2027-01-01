import { create } from 'zustand';

import type { IEncounter, IUpdateEncounterInput } from '@/types/encounter';

import { useEncounterStore } from '@/stores/useEncounterStore';
import { sendEncounterEditsOnLeave } from '@/stores/useEncounterStore.apiActions';
import { logger } from '@/utils/logger';

export type EncounterEdit = Pick<
  IUpdateEncounterInput,
  'mapConfig' | 'victoryConditions' | 'optionalRules'
>;

/** Edits not stored yet, by encounter; every page of an encounter shares them. */
const useUnsavedEdits = create<Readonly<Record<string, EncounterEdit>>>(
  () => ({}),
);

/** What the next save of an encounter sends, while one is already running. */
const nextSaves = new Map<string, EncounterEdit | null>();

/** The running saves of each encounter. */
const running = new Map<string, Promise<void>>();

/** Settles when nothing edited on the encounter waits to be stored. */
export async function encounterEditsStored(encounterId: string): Promise<void> {
  await running.get(encounterId);
}

/**
 * A closing tab may end before its `pagehide` request is out, and not every
 * browser sends `beforeunload`. Sending the same values twice does no harm.
 */
const LEAVE_EVENTS = ['beforeunload', 'pagehide'] as const;

/**
 * The edit without a board that is stored already, as an update keeps what it
 * does not name. A closing page may send little, and a large map would take
 * the other map settings down with it. While `running`, the save on its way,
 * brings another board, the one stored is about to go and is sent after all.
 */
function withoutStoredBoard(
  encounterId: string,
  edit: EncounterEdit,
  { mapConfig: running }: EncounterEdit,
): EncounterEdit {
  const stored = useEncounterStore.getState().getEncounter(encounterId);
  const { board, origin: _, ...settings } = edit.mapConfig ?? {};
  const stays = !running || !('board' in running) || running.board === board;
  return board && stays && board === stored?.mapConfig.board
    ? { ...edit, mapConfig: settings }
    : edit;
}

/** Sends the edit, then whatever was edited meanwhile, until nothing is left. */
async function saveInTurn(
  encounterId: string,
  first: EncounterEdit,
  save: (edit: EncounterEdit) => Promise<unknown>,
): Promise<void> {
  let edit: EncounterEdit | null | undefined = first;
  const onLeave = (): void =>
    sendEncounterEditsOnLeave(
      encounterId,
      withoutStoredBoard(
        encounterId,
        useUnsavedEdits.getState()[encounterId],
        edit ?? {},
      ),
    );
  LEAVE_EVENTS.forEach((name) => window.addEventListener(name, onLeave));
  while (edit) {
    nextSaves.set(encounterId, null);
    try {
      await save(edit);
    } catch (error) {
      // What was edited meanwhile must still go out.
      logger.error('Could not save the encounter settings:', error);
    }
    edit = nextSaves.get(encounterId);
  }
  LEAVE_EVENTS.forEach((name) => window.removeEventListener(name, onLeave));
  // Only now does the stored encounter show again.
  nextSaves.delete(encounterId);
  running.delete(encounterId);
  useUnsavedEdits.setState({ [encounterId]: undefined });
}

/**
 * Settings edited in place on an encounter page. A choice shows at once. One
 * save runs at a time for each encounter, also after a change of page, so an
 * older choice never lands on a newer one. Leaving the app sends what is not
 * stored yet at once.
 */
export function useEncounterEdits(
  encounterId: string | undefined,
  save: (edit: EncounterEdit) => Promise<unknown>,
): {
  /** The encounter with the choices that are not stored yet. */
  readonly withEdits: (encounter: IEncounter) => IEncounter;
  readonly change: (edit: EncounterEdit) => void;
  readonly isSaving: boolean;
} {
  const unsaved = useUnsavedEdits((edits) =>
    encounterId ? edits[encounterId] : undefined,
  );

  const change = (edit: EncounterEdit): void => {
    if (!encounterId) return;
    useUnsavedEdits.setState((edits) => ({
      [encounterId]: { ...edits[encounterId], ...edit },
    }));
    if (nextSaves.has(encounterId)) {
      nextSaves.set(encounterId, { ...nextSaves.get(encounterId), ...edit });
    } else {
      running.set(encounterId, saveInTurn(encounterId, edit, save));
    }
  };

  return {
    withEdits: (encounter) => ({
      ...encounter,
      ...unsaved,
      mapConfig: { ...encounter.mapConfig, ...unsaved?.mapConfig },
    }),
    change,
    isSaving: unsaved !== undefined,
  };
}
