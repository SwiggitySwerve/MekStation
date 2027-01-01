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
import { getUnitDraftFingerprint } from '@/unit-editor/unitEditSnapshot';
import { isUnitDraftModified } from '@/unit-editor/unitSaveState';

/** Names to try when another save keeps taking the one just suggested. */
const NAME_ATTEMPTS = 3;

/** The order's price and checks were for a design the editor no longer holds. */
export const REFIT_DESIGN_CHANGED =
  'The design changed while it was being ordered, so nothing was ordered or paid for. Check its current price, then press Save Refit Order again.';

/**
 * Resolves only once the library holds the design; throws the reason if not.
 * `priced` is the draft fingerprint of the design the order was priced for.
 */
export async function saveRefitDesign(
  editorUnitId: string,
  priced: string,
): Promise<ISavedRefitDesign> {
  const store = getUnitStore(editorUnitId);
  if (!store) throw new Error('The refit editor is no longer open.');
  const { chassis, model } = store.getState();
  const saveUnderFreeName = async () => {
    const { suggestedVariant: variant } =
      await customUnitApiService.suggestCloneName(chassis, model);
    // Asked after every wait: the save below reads the editor in this same step.
    if (
      isUnitDraftModified(
        () => getUnitDraftFingerprint(store.getState()),
        priced,
      )
    )
      throw new Error(REFIT_DESIGN_CHANGED);
    const outcome = await saveUnitToLibrary({
      tabId: editorUnitId,
      chassis,
      variant,
      getTab: (id) =>
        useTabManagerStore.getState().tabs.find((tab) => tab.id === id),
      renameTab: useTabManagerStore.getState().renameTab,
    });
    return { variant, outcome };
  };
  let { variant, outcome } = await saveUnderFreeName();
  // A suggested name is not reserved: another refit saved at the same moment
  // can take it first, so ask for the next free one.
  for (
    let attempt = 1;
    attempt < NAME_ATTEMPTS && outcome.kind === 'failed' && outcome.nameTaken;
    attempt += 1
  )
    ({ variant, outcome } = await saveUnderFreeName());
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
