/**
 * Finds the weapons that stand only in the critical slots.
 *
 * MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587 builds a mek from its slots.
 * The `Weapons:` list of a file can leave a mount out, so every complete mount
 * without an entry in that list is added. The app does the same in
 * sourceWeaponMounts.ts but resolves other names, so only its rules for
 * locations, slot counts and formulas are used here.
 */
import type { IVariableFormulas } from '@/types/equipment/VariableEquipment';

import { formulaEvaluator } from '@/services/equipment/FormulaEvaluator';
import { mapMechLocation } from '@/services/units/unitLoaderService/componentMappers';
import { compareSourceCriticalLocations } from '@/services/units/unitLoaderService/sourceWeaponMounts';
import { MechLocation } from '@/types/construction/CriticalSlotAllocation';
import weaponFormulas from '@/types/equipment/physicalWeaponFormulas.json';
import mountProfiles from '@/types/equipment/sourceWeaponMountProfiles.json';
import {
  getEquipmentCritEntries,
  isSuperHeavy,
} from '@/utils/construction/constructionRules/tonnage';
import {
  MISCELLANEOUS_CATALOG_FILES,
  NAME_MAPPINGS_DATA,
  WEAPON_CATALOG_FILES,
} from '@/utils/construction/equipmentBVCatalogData';
import { splitPartners } from '@/utils/construction/slotOperations/splitAllocation';

import type { Warn } from '../../catalog';
import type { JsonObject } from '../../json';

import routing from '../../../../public/data/equipment/registry-routing.json';
import { strip } from '../../python-values';
import { equipmentId } from '../../tables';

export interface Mount extends JsonObject {
  readonly id: string;
  readonly location: string;
  readonly slots?: readonly number[];
  readonly isRearMounted?: true;
  readonly isOmniPodMounted?: true;
}

interface Profile {
  readonly grouping: string;
  readonly aliases?: readonly string[];
}

interface CatalogItem {
  readonly name: string;
  readonly category: unknown;
  readonly criticalSlots: number;
  readonly formula?: IVariableFormulas;
}

const PROFILES: ReadonlyMap<string, Profile> = new Map(
  Object.entries(mountProfiles),
);
const FORMULAS: ReadonlyMap<string, IVariableFormulas> = new Map(
  Object.entries(weaponFormulas as Readonly<Record<string, IVariableFormulas>>),
);
const WEAPON_CATEGORIES: ReadonlySet<unknown> = new Set([
  'Energy',
  'Ballistic',
  'Missile',
  'Physical',
  'Artillery',
]);

/** The letters and digits of a name, without a count in front. */
export function nameKey(name: string): string {
  return name
    .toLowerCase()
    .replace(/^\d+[- ]/, '')
    .replace(/[^a-z0-9]/g, '');
}

function withoutClan(id: string): string {
  return id.replace(/^clan-/, '');
}

function buildCatalog(): ReadonlyMap<string, CatalogItem> {
  const items = new Map<string, CatalogItem>();
  for (const files of [WEAPON_CATALOG_FILES, MISCELLANEOUS_CATALOG_FILES])
    for (const item of files.flatMap((file) => file.items ?? [])) {
      const id = String(item.id);
      // A later weapon file replaces an entry; a miscellaneous one never does.
      if (files === MISCELLANEOUS_CATALOG_FILES && items.has(id)) continue;
      items.set(id, {
        name: String(item.name),
        category: item.category,
        criticalSlots: Number(item.criticalSlots ?? 0),
        formula: FORMULAS.get(String(item.variableEquipmentId ?? id)),
      });
    }
  return items;
}

const CATALOG = buildCatalog();

const PROFILE_IDS: ReadonlyMap<string, string> = new Map(
  [...PROFILES].flatMap(([id, { aliases = [] }]) =>
    [id, ...aliases].map((name) => [nameKey(name), id] as const),
  ),
);

/** Every key of a mapped name: as written, and as the id that the converters make of it. */
function mappedKeys(name: string): string[] {
  return [nameKey(name), nameKey(equipmentId(name))];
}

const PREVIOUS_IDS: ReadonlyMap<string, string> = new Map(
  Object.entries(routing.previousIds),
);
const CATALOG_IDS: ReadonlyMap<string, string> = new Map([
  ...[...CATALOG].flatMap(([id, { name }]) =>
    [id, name].map((text) => [nameKey(text), id] as const),
  ),
  ...Object.entries(NAME_MAPPINGS_DATA).flatMap(([name, id]) =>
    typeof id === 'string'
      ? mappedKeys(name).map(
          (key) => [key, PREVIOUS_IDS.get(id) ?? id] as const,
        )
      : [],
  ),
]);

/** Names whose weapon depends on the side of the unit. */
const ROUTES = new Map(
  Object.entries(routing.techRoutes).map(([name, route]) => [
    nameKey(name),
    route,
  ]),
);

/** Every key that can stand for a weapon in the `Weapons:` list, by id without `clan-`. */
function buildListKeys(): ReadonlyMap<string, ReadonlySet<string>> {
  const keys = new Map<string, Set<string>>();
  const add = (id: string, names: readonly string[]) => {
    const known = keys.get(withoutClan(id)) ?? new Set();
    names.forEach((name) => known.add(name));
    keys.set(withoutClan(id), known);
  };
  for (const [key, id] of CATALOG_IDS) add(id, [key]);
  for (const [name, route] of Object.entries(routing.techRoutes))
    for (const id of Object.values(route)) add(id, mappedKeys(name));
  return keys;
}

const LIST_KEYS = buildListKeys();

interface SlotWeapon {
  readonly slot: number;
  readonly id: string;
  /** How many slots one mount takes. */
  readonly count: number;
  readonly isPhysical: boolean;
  /** One mount has slots in several locations, for example Talons. */
  readonly isSpread: boolean;
  readonly listKeys: ReadonlySet<string>;
  readonly isRear: boolean;
  readonly isOmniPod: boolean;
}

interface Chassis {
  readonly tonnage: number;
  readonly isQuad: boolean;
  readonly isClan: boolean;
}

function findId(name: string, isClan: boolean): string | undefined {
  const key = nameKey(name);
  const route = ROUTES.get(key);
  return (
    PROFILE_IDS.get(key) ??
    PROFILE_IDS.get(key.replace(/^(?:clan|is|cl)/, '')) ??
    (route ? route[isClan ? 'CLAN' : 'INNER_SPHERE'] : CATALOG_IDS.get(key))
  );
}

function slotCount(item: CatalogItem, { tonnage, isQuad }: Chassis): number {
  const { criticalSlots, formula } = item;
  if (!formula) return criticalSlots;
  const context = { tonnage, isQuad: Number(isQuad) };
  const weight = formulaEvaluator.evaluate(formula.weight, context);
  return formulaEvaluator.evaluate(formula.criticalSlots, {
    ...context,
    weight,
  });
}

/** Reads one slot; undefined when it holds no weapon. */
function readSlot(
  text: string,
  slot: number,
  chassis: Chassis,
): SlotWeapon | undefined {
  if (/ammo|ammunition|\bshots?\b/i.test(text)) return undefined;
  const name = strip(
    text
      .replace(/\s*\((?:r|rear|omnipod|armored|t)\)/gi, '')
      .replace(/:SIZE:[\d.]+/gi, ''),
  );
  const id = findId(name, chassis.isClan);
  const item = id === undefined ? undefined : CATALOG.get(id);
  if (id === undefined || item === undefined) return undefined;
  const profile = PROFILES.get(id);
  if (!profile && !WEAPON_CATEGORIES.has(item.category)) return undefined;

  const shortName = item.name
    .replace(/\s*\((?:Clan|IS)\)/gi, '')
    .replace(/^Clan /, '');
  const names = [id, withoutClan(id), name, item.name, shortName];
  return {
    slot,
    id,
    // Mek.java:3484-3492, MtfFile.java:1156-1166.
    count: getEquipmentCritEntries(
      slotCount(item, chassis),
      isSuperHeavy(chassis.tonnage),
    ),
    isPhysical: profile !== undefined,
    isSpread: profile?.grouping === 'spread',
    listKeys: new Set([
      ...[...names, ...(profile?.aliases ?? [])].map(nameKey),
      ...(LIST_KEYS.get(withoutClan(id)) ?? []),
    ]),
    isRear: /\((?:r|rear)\)/i.test(text),
    isOmniPod: /\(omnipod\)/i.test(text),
  };
}

interface Section {
  readonly location: string;
  readonly place: MechLocation;
  /** The weapon slots that no mount has taken yet. */
  free: readonly SlotWeapon[];
}

/** The locations a split weapon continues into: the inner one first, then in native order. */
function partnersOf(place: MechLocation): MechLocation[] {
  const partners = splitPartners(place);
  // Only the center torso has no inner location.
  const inner =
    place === MechLocation.CENTER_TORSO ? [] : partners.splice(0, 1);
  return [...inner, ...partners.sort(compareSourceCriticalLocations)];
}

type Part = readonly [section: Section, slots: readonly SlotWeapon[]];

/** WeaponType.java:2619-2621: only a weapon of 8 slots or more can be split. */
function canSplit({ count, isPhysical }: SlotWeapon): boolean {
  return count >= 8 && !isPhysical;
}

/**
 * The list entries behind the first of a split weapon whose slots, all
 * together, make one mount: a file can name such a mount once per location.
 */
function repeatedEntries(
  listed: readonly Mount[],
  slots: readonly SlotWeapon[],
): ReadonlySet<Mount> {
  return new Set(
    slots
      .filter(
        (weapon) =>
          canSplit(weapon) &&
          slots.filter(({ id }) => id === weapon.id).length === weapon.count,
      )
      .flatMap(({ listKeys }) =>
        listed.filter(({ id }) => listKeys.has(nameKey(id))).slice(1),
      ),
  );
}

/** The free slots that belong to the mount which starts at `weapon`, by location. */
function findParts(
  sections: readonly Section[],
  start: Section,
  weapon: SlotWeapon,
): Part[] {
  const { id, count, isSpread } = weapon;
  const take = (section: Section, size: number): Part => [
    section,
    section.free.filter((slot) => slot.id === id).slice(0, size),
  ];
  if (isSpread)
    return sections
      .map((section) => take(section, count))
      .filter(([, slots]) => slots.length > 0);

  const main = take(start, count);
  const missing = count - main[1].length;
  if (missing === 0 || !canSplit(weapon)) return [main];
  for (const place of partnersOf(start.place)) {
    const partner = sections.find((section) => section.place === place);
    if (!partner) continue;
    const rest = take(partner, missing);
    if (rest[1].length === missing) return [main, rest];
  }
  return [main];
}

/** The equipment list, and behind it each complete mount that the list does not have. */
export function addSlotWeapons(
  listed: readonly Mount[],
  criticals: ReadonlyMap<string, readonly string[]>,
  unit: Omit<Chassis, 'isQuad'>,
  warn: Warn,
): Mount[] {
  const chassis = {
    ...unit,
    isQuad: [...criticals.keys()].some((name) => name.startsWith('FRONT_')),
  };
  const sections = [...criticals]
    .flatMap(([location, slots]): Section[] => {
      const place = mapMechLocation(location);
      if (place === undefined) return [];
      const free = slots.flatMap(
        (text, index) => readSlot(text, index, chassis) ?? [],
      );
      return [{ location, place, free }];
    })
    // MtfFile.java:545-548.
    .sort((left, right) =>
      compareSourceCriticalLocations(left.place, right.place),
    );

  // Read before the mounts below take their slots.
  const repeated = repeatedEntries(
    listed,
    sections.flatMap(({ free }) => free),
  );
  const unmatched = [...listed];
  const added: Mount[] = [];
  for (const section of sections) {
    // The mounts below take slots out of `free` while this copy is read.
    for (const weapon of section.free) {
      if (!section.free.includes(weapon) || weapon.count <= 0) continue;
      const parts = findParts(sections, section, weapon);
      const total = parts.reduce((sum, [, slots]) => sum + slots.length, 0);
      if (total !== weapon.count) {
        warn(
          `Incomplete source weapon allocation: ${weapon.id} at ${section.location}`,
        );
        continue;
      }
      for (const [part, slots] of parts)
        part.free = part.free.filter((slot) => !slots.includes(slot));

      // The list can name either half of a split mount.
      const match = unmatched.findIndex(
        ({ id, location }) =>
          weapon.listKeys.has(nameKey(id)) &&
          parts.some(([part]) => part.location === location),
      );
      if (match >= 0) {
        unmatched.splice(match, 1);
        continue;
      }
      const [[first, slots]] = parts;
      added.push({
        id: weapon.id,
        location: first.location,
        slots: slots.map(({ slot }) => slot),
        isRearMounted: weapon.isRear || undefined,
        isOmniPodMounted: weapon.isOmniPod || undefined,
      });
    }
  }
  return [...listed.filter((mount) => !repeated.has(mount)), ...added];
}
