import { useRef, useState } from 'react';

import type { IEncounter, IUpdateEncounterInput } from '@/types/encounter';

import { sendEncounterEditsOnLeave } from '@/stores/useEncounterStore.apiActions';

export type EncounterEdit = Pick<
  IUpdateEncounterInput,
  'mapConfig' | 'victoryConditions' | 'optionalRules'
>;

/**
 * Settings edited in place on an encounter page. A choice shows at once and
 * the saves go out one after another, so quick typing loses nothing. Leaving
 * the page sends what is not stored yet at once.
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
  const saves = useRef<Promise<unknown>>(Promise.resolve());
  const queue = useRef<{ edit: EncounterEdit; onLeave: () => void }>(null);

  const change = (edit: EncounterEdit): void => {
    setUnsaved((current) => ({ ...current, ...edit }));
    if (!queue.current) {
      const started = {
        edit: {},
        onLeave: () => sendEncounterEditsOnLeave(encounterId, started.edit),
      };
      queue.current = started;
      // Not tied to this component: in-app links unmount it while saves wait.
      window.addEventListener('pagehide', started.onLeave);
    }
    const { onLeave } = queue.current;
    Object.assign(queue.current.edit, edit);
    const latest = saves.current.then(() => save(edit));
    saves.current = latest;
    // Only the last save hands the display back to the stored encounter.
    void latest.then(() => {
      if (saves.current !== latest) return;
      window.removeEventListener('pagehide', onLeave);
      queue.current = null;
      setUnsaved(null);
    });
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
