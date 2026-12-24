/**
 * Which group of the campaign's price settings one part belongs to. Repairs,
 * orders, sales and refits all name their parts to this function.
 */
import { isSuit } from '@/lib/unit-cost/smallUnitParts';
import { getEquipmentEntry } from '@/utils/construction/equipmentBV/resolution';

const letters = (text: string): string =>
  text.toLowerCase().replace(/[^a-z0-9]+/g, ' ');

/** Parts of a unit's frame, by the names tickets and unit files give them. */
const SYSTEMS: readonly (readonly [name: RegExp, group: string])[] = [
  [/\bactuator\b|\bhip\b|\bshoulder\b/, 'actuator'],
  [/\bgyro\b/, 'gyro'],
  [/\bengine\b/, 'engine'],
  [/\bcockpit\b|\blife support\b|\bsensors?\b/, 'cockpit'],
  [/\bheat ?sinks?\b/, 'heatSink'],
  [/\bjump ?jets?\b|\bjump boosters?\b|\bumu\b/, 'jumpJet'],
  [/\binternal structure\b|\bendo\b|\bstructure\b/, 'structure'],
  [/\barmou?r\b|\bferro\b/, 'armor'],
];

/**
 * Items the catalog files under Miscellaneous whose names read like a part of
 * the frame: electronics, and worn or carried gear that is no unit's armor,
 * life support or physical weapon.
 */
const ELECTRONICS =
  /\b(ecm|c3i?|nc3|tag)\b|ecm ?suite|searchlight|targeting computer|\b(improved|heat|remote) sensors?\b|camera|tactical analysis/;
const GEAR =
  /sneak suit|armou?r kit|^heavy armor\b|extended life support|particle field|polarization|\bturret\b/;

const CATEGORIES: Readonly<Record<string, string>> = {
  energy: 'energy',
  ballistic: 'ballistic',
  missile: 'missile',
  artillery: 'artillery',
  physical: 'physical',
  'active probe': 'electronics',
  'c3 system': 'electronics',
  ecm: 'electronics',
  targeting: 'electronics',
  tag: 'electronics',
  communications: 'electronics',
  electronics: 'electronics',
  'heat sink': 'heatSink',
  'jump jet': 'jumpJet',
};

/**
 * Artillery pieces the catalog files as ballistic or missile weapons. Its
 * `Artillery` subtype also marks the 'Mech mortars, which are not artillery.
 */
const ARTILLERY =
  /cruise ?missile|arrow iv|tube artillery|long ?tom|\bsniper\b|\bthumper\b/;

const PHYSICAL =
  /\b(hatchet|sword|mace|claw|claws|talons|lance|flail|chain whip|retractable blade|spikes|vibroblade|wrecking ball|saw|shield|buzzsaw)\b/;

/** The group of a part by its name or catalog id. */
export function partPriceGroup(part: string): string {
  // A suit's name repeats its weapons, which are not what is bought.
  if (isSuit(part)) return 'other';
  const entry = getEquipmentEntry(part);
  const name = letters(`${entry?.name ?? ''} ${part}`);
  // Only a bin's record counts its shots by the ton.
  if (
    entry?.shotsPerTon !== undefined ||
    /\bammo\b|\bammunition\b|\bpods$/.test(letters(part))
  )
    return 'ammunition';
  const known = CATEGORIES[letters(entry?.category ?? '').trim()];
  if (known === 'ballistic' || known === 'missile') {
    if (/\btag\b/.test(name)) return 'electronics';
    if (ARTILLERY.test(name) && !/rifle/.test(name)) return 'artillery';
  }
  if (known) return known;
  if (GEAR.test(name)) return 'other';
  if (ELECTRONICS.test(name)) return 'electronics';
  const system = SYSTEMS.find(([pattern]) => pattern.test(name))?.[1];
  if (system) return system;
  return PHYSICAL.test(name) ? 'physical' : 'other';
}
