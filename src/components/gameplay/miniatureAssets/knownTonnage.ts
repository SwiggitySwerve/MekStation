/**
 * The one owner of "is this weapon's tonnage known". A missing weight is
 * unknown, and so is 0, which the unit loader writes for equipment it cannot
 * resolve. Neither is ever a 0 t weapon. When this is false the value can
 * still be 0, although TypeScript narrows it to undefined.
 * @spec openspec/changes/artist-model-hotswap-no-procedural-fallback/specs/unit-sprite-system/spec.md
 */
export function isKnownTonnage(weight: number | undefined): weight is number {
  return weight !== undefined && weight > 0;
}
