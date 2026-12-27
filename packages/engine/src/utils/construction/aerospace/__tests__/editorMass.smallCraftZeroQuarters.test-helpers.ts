/**
 * Catalog load and save/reopen fixtures shared by the engine and store cases of
 * the Small Craft zero-quarters tests.
 */

import type { AerospaceState } from '@/unit-editor/aerospaceState';

import {
  loadCanonicalState,
  saveAndColdReopen,
} from '@/utils/construction/aerospace/__tests__/editorMass.smallCraftColdZero.test-helpers';

export async function loadMapAndRoundTripCatalogAerospace(
  fileName: string,
  unitId: string,
): Promise<{ mapped: AerospaceState; reopened: AerospaceState }> {
  const mapped = await loadCanonicalState(fileName, unitId);
  const { reopened } = await saveAndColdReopen(mapped, `custom-${unitId}`, {
    label: fileName,
    reopenedId: `reopened-${unitId}`,
  });
  return { mapped, reopened };
}
