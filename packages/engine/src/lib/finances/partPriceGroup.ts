/**
 * Which group of the campaign's price settings one part belongs to. Repairs,
 * orders, sales and refits all name their parts to this function.
 */
import { getEquipmentEntry } from '@/utils/construction/equipmentBV/resolution';

const letters = (text: string): string =>
  text.toLowerCase().replace(/[^a-z0-9]+/g, ' ');

/** Parts of a unit's frame, by the names tickets and unit files give them. */
const SYSTEMS: readonly (readonly [name: RegExp, group: string])[] = [
  [/\bammo\b|\bammunition\b|\bpods$/, 'ammunition'],
  [/\bactuator\b|\bhip\b|\bshoulder\b/, 'actuator'],
  [/\bgyro\b/, 'gyro'],
  [/\bengine\b/, 'engine'],
  [/\bcockpit\b|\blife support\b|\bsensors?\b/, 'cockpit'],
  [/\bheat ?sinks?\b/, 'heatSink'],
  [/\bjump ?jets?\b|\bjump booster\b|\bumu\b/, 'jumpJet'],
  [/\binternal structure\b|\bendo\b|\bstructure\b/, 'structure'],
  [/\barmou?r\b|\bferro\b/, 'armor'],
];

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

const PHYSICAL =
  /\b(hatchet|sword|mace|claw|claws|talons|lance|flail|chain whip|retractable blade|spikes|vibroblade|wrecking ball|saw|shield|buzzsaw)\b/;

/** The group of a part by its name or catalog id. */
export function partPriceGroup(part: string): string {
  const entry = getEquipmentEntry(part);
  const known = CATEGORIES[letters(entry?.category ?? '').trim()];
  const name = letters(`${entry?.name ?? ''} ${part}`);
  if (known && !/\bammo\b/.test(letters(part))) return known;
  const system = SYSTEMS.find(([pattern]) => pattern.test(name))?.[1];
  if (system) return system;
  return PHYSICAL.test(name) ? 'physical' : 'other';
}
