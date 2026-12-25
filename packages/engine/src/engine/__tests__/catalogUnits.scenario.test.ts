/**
 * What must hold for every unit of the published catalog once the compendium
 * adapter has read it. The adapter reads each unit once, for all the checks.
 */
import type { IAdaptedUnit } from '@/engine/types';

import { getWeaponData } from '@/engine/adapters/CompendiumAdapter.weaponData';
import { stripSlotTagMarkers } from '@/simulation/runner/UnitHydrationCatalogSlots';
import { isNonWeaponCriticalSlot } from '@/simulation/runner/UnitHydrationCriticalSlotClassification';
import { consumeAmmo } from '@/utils/gameplay/ammoTracking';
import { drawsFromBin, hasBinFor } from '@/utils/gameplay/ammoTracking/state';
import {
  isAmmoDependent,
  isEnergyWeapon,
} from '@/utils/gameplay/ammoTracking/weapons';
import { TRAILING_SLOT_TAG_REGEX } from '@/utils/gameplay/criticalSlotMarkers';

import { adaptUnitFromData } from '../adapters/CompendiumAdapter';
import {
  catalogUnitFiles,
  readCatalogUnit,
  type CatalogUnitFile,
} from './catalogBattle';

/** Ammunition in the unit files that the ammunition catalog does not hold. */
const NO_AMMUNITION_RECORD =
  /^(?:fluid-gun|nail-rivet-gun|(?:clan-)?mech-mortar-4)$/;
/** Launchers a unit file lists under the id of the ordinary launcher. */
const FILE_LOST_THE_TYPE =
  /LRT|SRT|Torpedo|\((?:I-?)?OS\)|(?:\d|LRM|SRM)I?OS\b/i;
/** MegaMek gives these no damage of their own; each has another effect. */
const WITHOUT_DAMAGE =
  /narc|anti-missile|\bams\b|tag|plasma cannon|tsemp|grenade launcher|c3 (?:remote|master computer|boosted master)|centurion/i;
/** Damage a unit file or catalog record cannot tell yet (catalog changes). */
const RECORD_IS_WRONG = /^(?:Fluid Gun|Nail\/Rivet Gun)$/;

const starved: string[] = [];
const withoutRound: string[] = [];
const slotFaults: string[] = [];
const dry = new Set<string>();
const zeroDamage = new Set<string>();

/** Weapons with nothing to draw on, beside ammunition no weapon takes. */
function findStarved(file: string, unit: IAdaptedUnit): void {
  const ammoState = unit.ammoState ?? {};
  const families = (weapon: (typeof unit.weapons)[number]) => [
    weapon.ammoWeaponType ?? weapon.name,
    ...(weapon.firingModes?.modes.flatMap((mode) =>
      mode.ammoWeaponType ? [mode.ammoWeaponType] : [],
    ) ?? []),
  ];
  const hungry = unit.weapons.filter(
    (weapon) =>
      (isAmmoDependent(weapon) || !isEnergyWeapon(weapon.name)) &&
      !hasBinFor(ammoState, families(weapon), weapon.id),
  );
  if (hungry.length === 0) return;
  const unclaimed = Object.values(ammoState).some(
    (bin) =>
      bin.isExplosive &&
      !bin.weaponType.startsWith('coolant-pod') &&
      !unit.weapons.some((weapon) =>
        families(weapon).some((type) =>
          drawsFromBin({ id: weapon.id, ammoWeaponType: type }, bin),
        ),
      ),
  );
  if (unclaimed)
    starved.push(`${file}: ${hungry.map(({ name }) => name).join(', ')}`);
}

/** One-shot mounts beyond the rounds that belong to a mount. */
function findWithoutRound(
  file: string,
  source: CatalogUnitFile,
  unit: IAdaptedUnit,
): void {
  const mounts = ((source.equipment ?? []) as { id: string }[]).filter(
    ({ id }) => /-i?-?os$|ios$|\dos$/.test(id),
  );
  if (mounts.length === 0) return;
  const rounds = Object.values(unit.ammoState ?? {}).filter(
    (bin) => bin.weaponId !== undefined,
  ).length;
  if (rounds < mounts.length)
    withoutRound.push(`${file}: ${mounts.map(({ id }) => id).join(', ')}`);
}

/** Weapon slots without their weapon, and weapons without their slots. */
function findSlotFaults(file: string, unit: IAdaptedUnit): void {
  const slots = Object.entries(unit.criticalSlotManifest ?? {}).flatMap(
    ([location, entries]) =>
      entries.map((entry) => ({
        ...entry,
        location,
        name: stripSlotTagMarkers(
          entry.componentName.replace(TRAILING_SLOT_TAG_REGEX, ''),
        ),
      })),
  );
  for (const { componentName, weaponId, location, name } of slots) {
    if (weaponId || isNonWeaponCriticalSlot(componentName)) continue;
    if (getWeaponData(name))
      slotFaults.push(`${file}: ${location} ${componentName} has no gun`);
  }
  // Guns of one name in one location are one size.
  const sizes = new Map<string, number>();
  for (const weapon of unit.weapons) {
    const own = slots.filter((slot) => slot.weaponId === weapon.id);
    const names = [...new Set(own.map((slot) => slot.name))];
    if (names.length !== 1) {
      slotFaults.push(`${file}: ${weapon.id} has slots [${names.join(', ')}]`);
      continue;
    }
    const key = `${weapon.location} ${names[0]}`;
    if ((sizes.get(key) ?? own.length) !== own.length)
      slotFaults.push(`${file}: uneven ${key}`);
    sizes.set(key, own.length);
  }
}

/** Weapons that cannot take one round from the bins of their own unit. */
function findDry(
  file: string,
  source: CatalogUnitFile,
  unit: IAdaptedUnit,
): void {
  const slots = Object.values(source.criticalSlots ?? {})
    .flat()
    .join(' ');
  for (const weapon of unit.weapons) {
    const type = weapon.ammoWeaponType ?? weapon.id;
    if (isEnergyWeapon(weapon.name) || NO_AMMUNITION_RECORD.test(type)) {
      continue;
    }
    if (consumeAmmo(unit.ammoState ?? {}, '', weapon.name, 1, weapon.id)) {
      continue;
    }
    if (!FILE_LOST_THE_TYPE.test(slots))
      dry.add(`${file.split('/').pop() ?? file}: ${weapon.name}`);
  }
}

beforeAll(() => {
  for (const family of ['battlemechs', 'vehicles', 'aerospace']) {
    for (const file of catalogUnitFiles(family)) {
      const source = readCatalogUnit(file);
      const unit = adaptUnitFromData(source);
      findStarved(file, unit);
      if (family === 'aerospace') continue;
      findWithoutRound(file, source, unit);
      if (family === 'vehicles') continue;
      findSlotFaults(file, unit);
      findDry(file, source, unit);
      for (const { name, damage } of unit.weapons)
        if (!(damage > 0)) zeroDamage.add(name);
    }
  }
}, 120_000);

/**
 * Every ammunition weapon with nothing to draw on, on a unit that carries
 * explosive ammunition no weapon takes. A coolant pod is no weapon's
 * ammunition and does not count.
 */
it('leaves no catalog gun without the ammunition its unit carries for it', () => {
  expect(starved).toEqual([]);
});

it("gives every one-shot mount of a 'Mech or vehicle its own round", () => {
  expect(withoutRound).toEqual([]);
});

/**
 * A critical hit on a weapon's slot takes that gun. MegaMek builds each mount
 * from the name in its slot (MtfFile.java:1052-1056, 48fcb2f64).
 */
it('binds every weapon slot of every catalog BattleMech to its weapon', () => {
  expect(slotFaults).toEqual([]);
});

it('feeds every ammunition weapon on a catalog BattleMech', () => {
  expect([...dry]).toEqual([]);
});

it('gives every weapon of a catalog BattleMech the damage it does', () => {
  const unexplained = [...zeroDamage].filter(
    (name) => !WITHOUT_DAMAGE.test(name) && !RECORD_IS_WRONG.test(name),
  );
  expect(unexplained).toEqual([]);
});
