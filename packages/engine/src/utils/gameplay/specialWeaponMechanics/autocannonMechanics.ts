/**
 * Autocannon Mechanics Module
 *
 * Names the LB-X family. `autocannonModes.ts` owns the Ultra, Rotary and LB-X
 * fire modes.
 */

// =============================================================================
// Weapon Type Detection
// =============================================================================

export function isLBXAC(weaponId: string): boolean {
  const id = weaponId.toLowerCase();
  return (
    /^(?:clan-)?lb-\d+-x(?:-ac)?$/.test(id) ||
    id.includes('lb-x') ||
    id.includes('lbx')
  );
}
