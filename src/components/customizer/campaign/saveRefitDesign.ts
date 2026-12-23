/**
 * Saves the refit open in the editor as a new library design, so the order
 * can name the complete unit: weapons and armor placement as well as the
 * build. Uses the customizer's own library save; the design it started from
 * is never overwritten.
 */
import type { ISavedRefitDesign } from '@/types/campaign/Refit';

import { saveUnitToLibrary } from '@/components/customizer/tabs/unitLibrarySave';
import { customUnitApiService } from '@/services/units/CustomUnitApiService';
import { getUnitStore } from '@/stores/unitStoreRegistry';
import { useTabManagerStore } from '@/stores/useTabManagerStore';

/** Resolves only once the library holds the design; throws the reason if not. */
export async function saveRefitDesign(
  editorUnitId: string,
): Promise<ISavedRefitDesign> {
  const store = getUnitStore(editorUnitId);
  if (!store) throw new Error('The refit editor is no longer open.');
  const { chassis, model } = store.getState();
  const { suggestedVariant: variant } =
    await customUnitApiService.suggestCloneName(chassis, model);
  const outcome = await saveUnitToLibrary({
    tabId: editorUnitId,
    chassis,
    variant,
    getTab: (id) =>
      useTabManagerStore.getState().tabs.find((tab) => tab.id === id),
    renameTab: useTabManagerStore.getState().renameTab,
  });
  if (outcome.kind === 'refused') throw new Error(outcome.reason);
  if (outcome.kind === 'failed' || outcome.kind === 'conflict')
    throw new Error(outcome.message);
  // An edit made while saving is in the editor but not in the saved design.
  const receipt = store.getState().librarySave;
  if (outcome.kind === 'saved-with-warning' || !receipt)
    throw new Error(
      outcome.kind === 'saved-with-warning'
        ? outcome.message
        : 'The library did not return the saved refit design.',
    );
  return {
    unitRef: receipt.id,
    sourceVersion: receipt.version,
    chassis,
    variant,
  };
}
