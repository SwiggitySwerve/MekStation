/**
 * Alias Utilities
 *
 * Barrel export for all alias utility modules.
 * Provides alias generation for equipment name resolution.
 *
 * @module services/equipment/aliases
 */

export { addAmmunitionAliases, ammunitionAliasKey } from './ammunition';
export { parseLegacyMegaMekId } from './legacy';
export { addMiscEquipmentAliases } from './misc';
export { addStaticAliasMappings } from './static';
export { addCommonWeaponAliases } from './weapon';
