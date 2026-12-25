/**
 * The quirks whose file value carries a detail after the id: Obsolete its
 * years ("obsolete:2950,3146"), a chassis Directional Torso Mount its
 * locations ("directional_torso_mount:LT RT"). MegaMek 48fcb2f64.
 */

export type QuirkDetailKind = 'years' | 'locations';

export function quirkDetailKind(id: string): QuirkDetailKind | undefined {
  if (id === 'obsolete') return 'years';
  return id === 'directional_torso_mount' ||
    id === 'directional_torso_mount_360'
    ? 'locations'
    : undefined;
}

/** The codes a chassis mount may list (Mounted.java:1826-1829), in file order. */
export const MOUNT_LOCATIONS: readonly (readonly [
  code: string,
  name: string,
])[] = [
  ['H', 'Head'],
  ['LT', 'Left Torso'],
  ['RT', 'Right Torso'],
  ['CT', 'Center Torso'],
];

/**
 * The locations ticked before the player changes them: a two-way mount saved
 * without any means all three torsos (Entity.java:17222-17229).
 */
export function defaultMountLocations(id: string): readonly string[] {
  return id === 'directional_torso_mount' ? ['LT', 'RT', 'CT'] : [];
}

export type QuirkDetailResult =
  | { readonly value: string }
  | { readonly error: string };

/**
 * The typed years as the file holds them: obsolete from the first, made again
 * from the second, and so on (Entity.java:15801-15823), so each is later than
 * the one before.
 */
export function obsoleteYearsValue(text: string): QuirkDetailResult {
  if (!text.trim()) return { error: 'Enter the year production stopped.' };
  const years = text.split(',').map((year) => year.trim());
  if (!years.every((year) => /^\d{4}$/.test(year)))
    return { error: 'Write each year as four digits, separated by commas.' };
  if (years.some((year, at) => at > 0 && Number(year) <= Number(years[at - 1])))
    return { error: 'Each year must be later than the one before it.' };
  return { value: years.join(',') };
}

export function mountLocationsValue(
  codes: readonly string[],
): QuirkDetailResult {
  const listed = MOUNT_LOCATIONS.map(([code]) => code).filter((code) =>
    codes.includes(code),
  );
  return listed.length > 0
    ? { value: listed.join(' ') }
    : { error: 'Choose at least one location.' };
}
