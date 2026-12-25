/**
 * The model is optional. A chassis can already be a complete, multi-word name.
 * The unit files say "Unknown" for the first version of many Clan designs.
 */
export function composeUnitName(chassis: string, model: string): string {
  return model && model !== 'Unknown' ? `${chassis} ${model}` : chassis;
}

/** The chassis with the Clan's own name behind it, as Entity.getFullChassis: Mad Cat (Timber Wolf). */
export function fullChassis(unit: {
  readonly chassis: string;
  readonly clanName?: string;
}): string {
  return unit.clanName ? `${unit.chassis} (${unit.clanName})` : unit.chassis;
}

/** Whether a search text is part of a unit's name; its Clan name counts too. */
export function unitNameIncludes(
  unit: {
    readonly name?: string;
    readonly chassis: string;
    readonly variant?: string;
    readonly clanName?: string;
  },
  search: string,
): boolean {
  const { name = '', chassis, variant = '', clanName } = unit;
  const query = search.trim().toLowerCase();
  return [
    name,
    composeUnitName(chassis, variant),
    clanName ? composeUnitName(clanName, variant) : '',
    fullChassis(unit),
  ].some((text) => text.toLowerCase().includes(query));
}
