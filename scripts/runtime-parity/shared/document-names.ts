import { findEra } from '@/services/units/EnumParserRegistry';
import { withPublishedModel } from '@/services/units/unitIndexMapper';
import { mapMechLocation } from '@/services/units/unitLoaderService/componentMappers';

type JsonObject = Record<string, unknown>;

const isObject = (value: unknown): value is JsonObject =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * Renames armor locations to the names the loader reads them as (`LEFT_ARM` and
 * `Left Arm` are both `Left Arm`). A name the loader does not know keeps its own
 * key, and a second spelling of a location already present is marked repeated, so
 * both still show as a difference.
 */
function namedAllocation(allocation: JsonObject): JsonObject {
  const named: JsonObject = {};
  for (const [key, value] of Object.entries(allocation)) {
    const location = mapMechLocation(key) ?? key;
    named[
      Object.hasOwn(named, location) ? `${location} (repeated)` : location
    ] = value;
  }
  return named;
}

/**
 * A BattleMech document with its era, model and armor locations under the
 * loader's own names. The catalog spells them differently from the save dialog,
 * and calls a blank model "Unknown"; without this every mech counts as losing
 * its armor, and a real loss cannot be seen. Values and every other key stay as
 * they are.
 */
export function namedMechDocument(document: JsonObject): JsonObject {
  const { armor, era, year } = document;
  const knownEra =
    typeof era === 'string' && typeof year === 'number'
      ? findEra(era, year)
      : undefined;
  return {
    ...withPublishedModel(document),
    ...(knownEra === undefined ? {} : { era: knownEra }),
    ...(isObject(armor) && isObject(armor.allocation)
      ? { armor: { ...armor, allocation: namedAllocation(armor.allocation) } }
      : {}),
  };
}
