import { CATALOG_TO_RUNNER_LOC } from '@/types/gameplay/CatalogCombatLocations';

import { normalizeEquipmentLocation } from './UnitHydrationText';

export { CATALOG_TO_RUNNER_LOC };

export function runnerCriticalLocationFromCatalogLocation(
  location: string,
): string | undefined {
  const normalized = normalizeEquipmentLocation(location)
    .toUpperCase()
    .replace(/[\s-]+/g, '_');
  return CATALOG_TO_RUNNER_LOC[normalized];
}
