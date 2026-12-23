/** Where each weapon is mounted, by weapon id. */
export function weaponLocationByIdFromWeapons(
  weapons: readonly { readonly id: string; readonly location?: string }[],
): Readonly<Record<string, string>> | undefined {
  const out: Record<string, string> = {};
  for (const weapon of weapons) {
    if (weapon.location !== undefined && weapon.location.length > 0) {
      out[weapon.id] = weapon.location;
    }
  }
  return Object.keys(out).length > 0 ? out : undefined;
}
