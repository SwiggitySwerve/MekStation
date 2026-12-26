/**
 * Every catalog platoon and battle armor squad turns into the construction
 * blocks a battle's initial state reads.
 */
import { describe, expect, it } from '@jest/globals';
import { readdirSync } from 'node:fs';
import path from 'node:path';

import { gameUnitSchema } from '@/lib/events/replay/CombatLifecycleSharedSchemas';
import { toMovementCapability } from '@/utils/gameplay/adaptedUnitProjection';

import { adaptUnitFromData } from '../CompendiumAdapter';
import {
  adaptBattleArmorConstruction,
  adaptInfantryConstruction,
  extractSmallUnitWeapons,
  isBattleArmorDefinition,
  isInfantryDefinition,
} from '../CompendiumAdapter.smallUnits';
import {
  catalogUnit,
  NOT_CATALOG_UNITS,
  UNITS,
} from './catalogTurnUnit.test-support';

function files(family: string): string[] {
  return readdirSync(path.join(UNITS, family))
    .filter(
      (file) =>
        file.endsWith('.json') &&
        file !== 'index.json' &&
        !NOT_CATALOG_UNITS.has(file),
    )
    .map((file) => `${family}/${file}`);
}

const infantrySchema = gameUnitSchema.shape.infantryInit.unwrap();
const battleArmorSchema = gameUnitSchema.shape.battleArmorInit.unwrap();

function sweep(
  family: string,
  adapt: typeof adaptInfantryConstruction | typeof adaptBattleArmorConstruction,
) {
  const failed: string[] = [];
  const unarmed: string[] = [];
  const unresolved: string[] = [];
  const lost: string[] = [];
  const all = files(family);
  for (const file of all) {
    try {
      const unit = catalogUnit(file);
      const adapted = adapt(unit);
      if ('infantryInit' in adapted) infantrySchema.parse(adapted.infantryInit);
      else battleArmorSchema.parse(adapted.battleArmorInit);
      if (!Number.isFinite(adapted.bv) || adapted.bv <= 0)
        failed.push(`${file}: bv ${adapted.bv}`);
      if (adapted.equipment.length === 0) unarmed.push(file);
      const weapons = extractSmallUnitWeapons(adapted.equipment, unit.id);
      if (weapons.length !== adapted.equipment.length) lost.push(file);
      for (const name of adapted.unresolvedWeapons)
        unresolved.push(`${file}: ${name}`);
    } catch (error) {
      failed.push(`${file}: ${String(error).slice(0, 300)}`);
    }
  }
  return { failed, unarmed, unresolved, lost };
}

/** What the tests below ask of every small unit, each adapted once. */
let adaptedUnits:
  | readonly {
      readonly file: string;
      readonly launchesEmpty: boolean;
      readonly turnsAreFree: boolean | undefined;
    }[]
  | undefined;
const everyAdapted = () =>
  (adaptedUnits ??= ['battlearmor', 'infantry'].flatMap(files).map((file) => {
    const unit = adaptUnitFromData(catalogUnit(file));
    return {
      file,
      launchesEmpty: unit.weapons.some(
        ({ id, smallUnit }) =>
          (smallUnit?.isMissile || smallUnit?.carriedBy === 'fieldGun') &&
          !unit.ammo?.[id],
      ),
      turnsAreFree: toMovementCapability(unit).turnsAreFree,
    };
  }));

describe('small unit catalog adaptation', () => {
  it('adapts every catalog platoon', () => {
    const result = sweep('infantry', adaptInfantryConstruction);
    expect(result.failed).toEqual([]);
    expect(result.lost).toEqual([]);
    expect(result.unresolved).toEqual([]);
  });

  it('adapts every catalog battle armor squad', () => {
    const result = sweep('battlearmor', adaptBattleArmorConstruction);
    expect(result.failed).toEqual([]);
    expect(result.unresolved).toEqual([]);
    expect(result.lost).toEqual([]);
  });

  it('tells the two families apart', () => {
    const platoon = catalogUnit('infantry/clan-foot-point-anti-mech-srm.json');
    expect(isInfantryDefinition(platoon)).toBe(true);
    expect(isBattleArmorDefinition(platoon)).toBe(false);
  });

  it('gives a platoon one small arms line, ranged by two-per-squad secondaries', () => {
    const adapted = adaptInfantryConstruction(
      catalogUnit('infantry/clan-foot-point-anti-mech-srm.json'),
    );
    expect(adapted.armor).toEqual({ platoon: 0 });
    expect(adapted.structure).toEqual({ platoon: 25 });
    const [line, ...rest] = extractSmallUnitWeapons(adapted.equipment, 'p');
    expect(rest).toEqual([]);
    expect(line).toMatchObject({
      location: 'platoon',
      shortRange: 2,
      mediumRange: 4,
      longRange: 6,
      smallUnit: { carriedBy: 'platoon', burst: false },
    });
    // (0.52 x 3 rifles + 0.57 x 2 launchers) / 5 troopers.
    expect(line.smallUnit?.damagePerTrooper).toBeCloseTo(0.54, 10);
  });

  it('gives a squad one location per trooper and marks who carries each weapon', () => {
    const adapted = adaptBattleArmorConstruction(
      catalogUnit('battlearmor/Elemental Battle Armor [AP Gauss](Sqd5).json'),
    );
    expect(adapted.structure).toEqual({
      trooper_1: 1,
      trooper_2: 1,
      trooper_3: 1,
      trooper_4: 1,
      trooper_5: 1,
    });
    expect(adapted.armor.trooper_5).toBe(10);
    expect(adapted.battleArmorInit).toMatchObject({
      squadSize: 5,
      armorPointsPerTrooper: 10,
      stealthKind: 'none',
      hasMagneticClamp: false,
      hasVibroClaws: false,
      vibroClawCount: 0,
    });
    const weapons = extractSmallUnitWeapons(adapted.equipment, 'e');
    const srm = weapons.find((weapon) => weapon.smallUnit?.isMissile);
    expect(srm?.smallUnit).toMatchObject({
      carriedBy: 'squad',
      rackSize: 2,
      damagePerHit: 2,
    });
    expect(
      weapons.find((weapon) => weapon.smallUnit?.damagePerTrooper !== undefined)
        ?.smallUnit,
    ).toMatchObject({ damagePerTrooper: 0.52, burst: false });
  });

  it('loads every launcher and field gun of the catalog', () => {
    const empty = everyAdapted()
      .filter(({ launchesEmpty }) => launchesEmpty)
      .map(({ file }) => file);
    // The unit files of these guns list no ammunition.
    expect(empty).toEqual([
      'infantry/clan-field-gun-point-wheeled-clbx10-advanced.json',
      'infantry/clan-field-gun-point-wheeled-clbx2-advanced.json',
      'infantry/clan-field-gun-point-wheeled-clbx20-advanced.json',
      'infantry/clan-field-gun-point-wheeled-clbx5-advanced.json',
      'infantry/clan-field-gun-point-wheeled-cuac10-advanced.json',
      'infantry/clan-field-gun-point-wheeled-cuac2-advanced.json',
      'infantry/clan-field-gun-point-wheeled-cuac20-advanced.json',
    ]);
  });

  it('infantry with an artillery field gun pay for turns; every other infantry unit turns free', () => {
    const infantry = everyAdapted().filter(({ file }) =>
      file.startsWith('infantry/'),
    );
    const paying = infantry
      .filter(({ turnsAreFree }) => turnsAreFree !== true)
      .map(({ file }) => file);

    // Arrow IV, Long Tom, Sniper and Thumper (piece or cannon) field guns.
    expect(paying).toHaveLength(145);
    expect(paying).toEqual(
      expect.arrayContaining([
        'infantry/clan-field-artillery-arrow-iv.json',
        'infantry/field-artillery-thumper.json',
      ]),
    );
    expect(paying).not.toContain(
      'infantry/field-gun-platoon-affs-motorized-ac2-3067+.json',
    );
    expect(paying).not.toContain(
      'infantry/clan-foot-point-anti-mech-rifle.json',
    );
    expect(infantry.length - paying.length).toBeGreaterThan(1500);
  });
});
