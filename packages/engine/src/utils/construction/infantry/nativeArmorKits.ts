/**
 * Kit identity and properties shared with the catalog converter.
 * MegaMek 48fcb2f64, MiscType.java:2561-3899, ConvInfantry.java:1230-1266.
 * Only the deprecated suits at MiscType.java:3684-3716 lack registry entries.
 */
import registry from '../../../../../../public/data/equipment/official/miscellaneous/java-registry.json';
import kits from './armorKitDefinitions.json';

const divisors = new Map(
  registry.items.flatMap((item) =>
    'damageDivisor' in item && typeof item.damageDivisor === 'number'
      ? [[item.name, item.damageDivisor] as const]
      : [],
  ),
);
const kitsByAlias = new Map(
  kits.flatMap((kit) =>
    [kit.name, ...kit.aliases].map(
      (alias) => [alias.toLowerCase(), kit] as const,
    ),
  ),
);

export function getInfantryKitDivisor(name: string): number | undefined {
  const kit = kitsByAlias.get(name.toLowerCase());
  if (!kit) return undefined;
  const divisor = kit.legacyDivisor ?? divisors.get(kit.name);
  if (divisor === undefined)
    throw new Error(`No generated divisor for infantry kit ${name}`);
  return divisor;
}

/** An installed kit supersedes custom properties, even if its own flag list is empty. */
export function resolveInfantryArmorFlags(
  kitName: string | undefined,
  customFlags: readonly string[] = [],
): readonly string[] {
  return kitName
    ? [...(kitsByAlias.get(kitName.toLowerCase())?.flags ?? [])]
    : [...customFlags];
}
