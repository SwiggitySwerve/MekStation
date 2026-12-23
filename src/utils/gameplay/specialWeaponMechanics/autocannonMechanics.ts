/**
 * Autocannon Mechanics Module
 *
 * Names the autocannon families. Rate of fire, cluster hits and jams resolve in
 * simulation/runner/phases/weaponAttackFiringModes.ts.
 *
 * @spec openspec/changes/full-combat-parity/specs/weapon-system/spec.md
 */

// =============================================================================
// Weapon Type Detection
// =============================================================================

export function isUltraAC(weaponId: string): boolean {
  const id = weaponId.toLowerCase();
  return /^(?:clan-)?uac-\d+$/.test(id) || id.includes('ultra');
}

export function isRotaryAC(weaponId: string): boolean {
  const id = weaponId.toLowerCase();
  return /^(?:clan-)?rac-\d+$/.test(id) || id.includes('rotary');
}

export function isLBXAC(weaponId: string): boolean {
  const id = weaponId.toLowerCase();
  return (
    /^(?:clan-)?lb-\d+-x(?:-ac)?$/.test(id) ||
    id.includes('lb-x') ||
    id.includes('lbx')
  );
}
