import { useRef, useState } from 'react';

import type { IEncounter, IUpdateEncounterInput } from '@/types/encounter';

import { sendEncounterEditsOnLeave } from '@/stores/useEncounterStore.apiActions';

export type EncounterEdit = Pick<
  IUpdateEncounterInput,
  'mapConfig' | 'victoryConditions' | 'optionalRules'
>;

/**
 * Settings edited in place on an encounter page. A choice shows at once and
 * the saves go out one after another, so quick typing loses nothing: what is
 * typed during a save goes out with the next one. Leaving the page sends what
 * is not stored yet at once.
 */
export function useEncounterEdits(
  encounterId: string,
  save: (edit: EncounterEdit) => Promise<unknown>,
): {
  /** The encounter with the choices that are not stored yet. */
  readonly withEdits: (encounter: IEncounter) => IEncounter;
  readonly change: (edit: EncounterEdit) => void;
  readonly isSaving: boolean;
} {
  const [unsaved, setUnsaved] = useState<EncounterEdit | null>(null);
  const queue = useRef<{
    unsaved: EncounterEdit;
    waiting: EncounterEdit | null;
  }>(null);

  const change = (edit: EncounterEdit): void => {
    setUnsaved((current) => ({ ...current, ...edit }));
    if (queue.current) {
      Object.assign(queue.current.unsaved, edit);
      queue.current.waiting = { ...queue.current.waiting, ...edit };
    } else {
      void saveInTurn(edit);
    }
  };

  const saveInTurn = async (first: EncounterEdit): Promise<void> => {
    const edits = {
      unsaved: { ...first },
      waiting: null as EncounterEdit | null,
    };
    const onLeave = () => sendEncounterEditsOnLeave(encounterId, edits.unsaved);
    queue.current = edits;
    // Not tied to this component: in-app links unmount it while saves wait.
    window.addEventListener('pagehide', onLeave);
    for (let next: EncounterEdit | null = first; next; next = edits.waiting) {
      edits.waiting = null;
      await save(next);
    }
    window.removeEventListener('pagehide', onLeave);
    queue.current = null;
    // Only the last save hands the display back to the stored encounter.
    setUnsaved(null);
  };

  return {
    withEdits: (encounter) => ({
      ...encounter,
      ...unsaved,
      mapConfig: { ...encounter.mapConfig, ...unsaved?.mapConfig },
    }),
    change,
    isSaving: unsaved !== null,
  };
}
