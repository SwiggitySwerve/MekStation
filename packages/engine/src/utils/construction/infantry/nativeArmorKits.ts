/**
 * Kit identity and properties shared with the catalog converter.
 * MegaMek 48fcb2f64, MiscType.java:2561-3899, ConvInfantry.java:1230-1266.
 * Only the deprecated suits at MiscType.java:3684-3716 lack registry entries.
 */
import type { AirTaint } from '@/types/gameplay/EnvironmentalConditions';
import type { IInfantry } from '@/types/unit/PersonnelInterfaces';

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

/**
 * The extreme temperatures a kit keeps its wearer alive in; a kit not listed
 * does neither (S_XCT_VACUUM is both, S_COLD_WEATHER cold, S_HOT_WEATHER
 * heat: MegaMek 48fcb2f64 MiscType.java:2812-3301). The combat suit counts
 * only under an optional rule this game does not have.
 */
const KIT_TEMPERATURES: Readonly<
  Record<string, IInfantry['temperatureProtection']>
> = {
  'Environment Suit, Hostile': 'both',
  'Environment Suit, Marine': 'both',
  'Aerospace Fighter Pilot Kit': 'both',
  Spacesuit: 'both',
  'Spacesuit, Combat': 'both',
  Snowsuit: 'cold',
  'Heat Suit': 'heat',
  'MekWarrior Kit (Clan)': 'heat',
  "Tanker's Smock": 'heat',
  'MechWarrior Cooling Suit': 'heat',
};

/**
 * What a platoon withstands. A kit answers for itself; without one, a sealed
 * or mechanized platoon withstands both (ConvInfantry.java:1209-1227).
 */
export function infantryTemperatureProtection(
  kitName: string | undefined,
  sealed: boolean,
  mechanized: boolean,
): IInfantry['temperatureProtection'] {
  const kit = kitName ? kitsByAlias.get(kitName.toLowerCase()) : undefined;
  if (kit) return KIT_TEMPERATURES[kit.name];
  return sealed || mechanized ? 'both' : undefined;
}

/**
 * The worst air a kit lets its wearer live in (S_TAINTED_ATMOSPHERE and
 * S_TOXIC_ATMOSPHERE, MegaMek 48fcb2f64 MiscType.java:2790-3301).
 */
const KIT_AIR: Readonly<Record<string, AirTaint>> = {
  'Environment Suit, Light': 'tainted',
  'Environment Suit, Hostile': 'toxic',
  'Environment Suit, Marine': 'toxic',
  'Aerospace Fighter Pilot Kit': 'toxic',
  Spacesuit: 'toxic',
  'Spacesuit, Combat': 'toxic',
};

export function kitAir(kitName: string | undefined): AirTaint | undefined {
  const kit = kitName ? kitsByAlias.get(kitName.toLowerCase()) : undefined;
  return kit && KIT_AIR[kit.name];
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
