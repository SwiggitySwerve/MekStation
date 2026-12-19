/** @spec openspec/changes/add-miniature-workshop/specs/unit-sprite-system/spec.md */
import {
  indexWorkshop,
  type WorkshopEntry,
} from '@/components/gameplay/miniatureWorkshop/catalog';
import { getNodeCanonicalUnitService } from '@/services/units/NodeCanonicalUnitService';

// A small cross-section for the first gallery page, followed by the full
// roster alphabetically. No equipment, campaign records or model meshes
// are serialized into the page's metadata.
const featured = [
  'Atlas',
  'Mad Cat',
  'Hunchback',
  'Raven',
  'Wasp',
  'Locust',
  'Marauder',
  'Warhammer',
  'Stalker',
  'Catapult',
  'King Crab',
  'Goliath',
  'Ares',
  'Stinger LAM',
  'Phoenix Hawk',
  'Rifleman',
];

export function workshopEntries(): readonly WorkshopEntry[] {
  const units = getNodeCanonicalUnitService().getIndexSync({
    family: 'battlemechs',
    strict: true,
  });
  const roster = indexWorkshop(units);
  const byId = new Map(units.map((unit) => [unit.id, unit]));
  const entries = new Map<
    string,
    WorkshopEntry & { variants: string[]; variantIds: string[] }
  >();
  for (const { id, chassis, variant, tonnage } of units) {
    const recipe = roster.get(chassis)?.get(tonnage);
    if (!recipe) throw new Error('Missing workshop model for ' + id);
    const ref = recipe.referenceId;
    let entry = entries.get(ref);
    if (!entry) {
      entry = {
        id: ref,
        chassis,
        variant: byId.get(ref)!.variant,
        tonnage,
        variants: [],
        variantIds: [],
      };
      entries.set(ref, entry);
    }
    entry.variants.push(variant);
    entry.variantIds.push(id);
  }
  const rank = (name: string) =>
    featured.includes(name) ? featured.indexOf(name) : featured.length;
  return [...entries.values()].sort(
    (a, b) =>
      rank(a.chassis) - rank(b.chassis) ||
      a.chassis.localeCompare(b.chassis) ||
      a.tonnage - b.tonnage,
  );
}
