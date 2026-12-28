import { loadCatalogBA } from './battleArmorLegacySuitMassReopen.test-helpers';

export function harjel(squadSize = 4) {
  return loadCatalogBA(`Gray Death Strike Suit (HarJel)(Sqd${squadSize}).json`);
}
