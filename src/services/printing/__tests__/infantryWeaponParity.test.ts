/**
 * Infantry record-sheet weapon stats come from the one infantry weapon
 * resolver, and the per-trooper damage matches pinned MegaMek
 * (`ConvInfantry.getDamagePerTrooper()` at 48fcb2f64) for every catalog
 * infantry unit. The fixture is the pinned oracle's output.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { IUnitContract } from '@/types/contracts';

import { buildInfantryUnitObject } from '@/components/customizer/infantry/buildInfantryUnitObject';
import { RecordSheetService } from '@/services/printing/RecordSheetService';
import {
  bindInfantry,
  computeDamagePerTrooper,
} from '@/services/printing/svgRecordSheetRenderer/infantry/bindings';
import { createDefaultInfantryState } from '@/unit-editor/infantryState';
import { mapInfantryDefinition } from '@/utils/construction/infantry/libraryMapping';

import pinned from './fixtures/infantryDamagePerTrooper.pinned.json';

const service = new RecordSheetService();
const unitsDir = join(process.cwd(), 'public/data/units/infantry');
const index = JSON.parse(readFileSync(join(unitsDir, 'index.json'), 'utf8'))
  .units as ReadonlyArray<{ id: string; path: string }>;

function catalogSheet(id: string) {
  const entry = index.find((unit) => unit.id === id);
  if (!entry) throw new Error(`No catalog infantry unit ${id}`);
  const definition = JSON.parse(
    readFileSync(join(unitsDir, entry.path), 'utf8'),
  ) as IUnitContract;
  const config = mapInfantryDefinition(definition);
  const state = { ...createDefaultInfantryState(config), ...config };
  const data = service.extractData(buildInfantryUnitObject(state));
  if (data.unitType !== 'infantry') throw new Error('Expected infantry data');
  return data;
}

const identity = {
  id: 'fixture',
  name: 'Fixture',
  chassis: 'Fixture',
  model: 'FX-1',
  tonnage: 3,
  techBase: 'Inner Sphere',
  rulesLevel: 'Standard',
  era: '3025',
  type: 'infantry',
} as const;

describe('catalog infantry record-sheet weapons', () => {
  it('resolves a catalog weapon id to its pinned stats, not zeros', () => {
    // InfantryRifleAutoRifleWeapon.java (48fcb2f64): infantryDamage 0.52,
    // ranges 1/2/3.
    const data = catalogSheet('aa-jump-infantry-292nd-league-regulars');
    expect(data.primaryWeapon).toMatchObject({
      name: 'InfantryAssaultRifle',
      infantryDamage: 0.52,
      minimumRange: 0,
      shortRange: 1,
      mediumRange: 2,
      longRange: 3,
    });
    // InfantrySupportMk2PortableAAWeapon.java: infantryDamage 0.81,
    // ranges 2/4/6; MegaMek damage per trooper 0.602857142857143.
    expect(data.secondaryWeapons[0]).toMatchObject({
      name: 'AA Weapon (Mk. 2, Man-Portable)',
      infantryDamage: 0.81,
      shortRange: 2,
      mediumRange: 4,
      longRange: 6,
      count: 2,
    });
    expect(computeDamagePerTrooper(data)).toBe(0.602857142857143);
  });

  it('prints the pinned Hammel Marksman long range', () => {
    // InfantrySniperRifleHammelMarksman.java:70 infantryRange 4;
    // InfantryWeapon.java:191-193 getLongRange() = infantryRange * 3.
    const data = catalogSheet('foot-platoon-affs-sniper-detachment-2505+');
    expect(data.primaryWeapon).toMatchObject({
      name: 'Sniper Rifle (Hammel Marksman)',
      infantryDamage: 0.28,
      minimumRange: 0,
      shortRange: 0,
      mediumRange: 0,
      longRange: 12,
    });
  });

  it('matches pinned MegaMek damage per trooper for every catalog unit', () => {
    const expected = pinned.damagePerTrooper as Record<string, number>;
    expect(index).toHaveLength(Object.keys(expected).length);
    const mismatches: string[] = [];
    for (const { id } of index) {
      const data = catalogSheet(id);
      const perTrooper = computeDamagePerTrooper(data);
      const row = bindInfantry(data).texts;
      const java = expected[id];
      const javaRow = Array.from({ length: 30 }, (_, i) =>
        String(Math.round(java * (i + 1))),
      );
      const sheetRow = javaRow.map((_, i) => row[`damage_${i + 1}`]);
      if (
        perTrooper !== java ||
        sheetRow.some((value, i) => value !== javaRow[i])
      )
        mismatches.push(`${id}: sheet ${perTrooper}, MegaMek ${java}`);
    }
    expect(mismatches).toEqual([]);
  });
});

function infantry(data: ReturnType<RecordSheetService['extractData']>) {
  if (data.unitType !== 'infantry') throw new Error('Expected infantry data');
  return data;
}

describe('unresolvable infantry weapons', () => {
  it('names an unknown primary weapon id and prints no damage for it', () => {
    const data = infantry(
      service.extractData({ ...identity, primaryWeaponId: 'no-such-weapon' }),
    );
    expect(data.primaryWeapon).toEqual({
      name: 'no-such-weapon',
      damage: '-',
      unresolved:
        "Infantry weapon 'no-such-weapon' is not an editor or catalog infantry weapon",
    });
    const { texts, notes } = bindInfantry(data);
    expect(texts.damage_1).toBe('-');
    expect(texts.damage_30).toBe('-');
    expect(notes).toEqual([data.primaryWeapon.unresolved]);
  });

  it('names an unknown secondary weapon and prints no damage row', () => {
    const data = infantry(
      service.extractData({
        ...identity,
        primaryWeaponId: 'inf-rifle',
        secondaryWeapon: 'Phaser',
        secondaryWeaponCount: 1,
      }),
    );
    expect(data.secondaryWeapons[0]).toMatchObject({
      name: 'Phaser',
      damage: '-',
      unresolved: expect.stringContaining("'Phaser'"),
    });
    expect(data.secondaryWeapons[0].infantryDamage).toBeUndefined();
    expect(computeDamagePerTrooper(data)).toBeUndefined();
    expect(bindInfantry(data).texts.damage_1).toBe('-');
  });
});
