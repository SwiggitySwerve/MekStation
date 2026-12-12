/**
 * The adapter derives the free-turn identity from the unit data (MegaMek
 * `TurnStep.java:76-79`): BattleArmor and conventional infantry turn free,
 * except infantry carrying field artillery (`ConvInfantry.java:2148`).
 */
import { describe, expect, it } from '@jest/globals';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

import type { IFullUnit } from '@/services/units/CanonicalUnitService';

import { toMovementCapability } from '../../GameEngine.helpers';
import { adaptUnitFromData } from '../CompendiumAdapter';

const UNITS = path.resolve('public/data/units');

function catalogUnit(rel: string): IFullUnit {
  return JSON.parse(readFileSync(path.join(UNITS, rel), 'utf8')) as IFullUnit;
}

function turnsAreFree(rel: string): boolean | undefined {
  return toMovementCapability(adaptUnitFromData(catalogUnit(rel))).turnsAreFree;
}

describe('adapted turnsAreFree', () => {
  it('BattleArmor turn free', () => {
    expect(
      turnsAreFree('battlearmor/Achileus Light Battle Armor (WoB)(Sqd4).json'),
    ).toBe(true);
  });

  it('Meks, vehicles and ProtoMechs pay', () => {
    expect(
      turnsAreFree(
        'battlemechs/3-succession-wars/standard/Marauder MAD-3R.json',
      ),
    ).toBeUndefined();
    expect(turnsAreFree('vehicles/AC-2 Carrier.json')).toBeUndefined();
    expect(turnsAreFree('protomechs/Basilisk 2.json')).toBeUndefined();
  });

  it('infantry with an artillery field gun pay; every other infantry unit turns free', () => {
    const paying: string[] = [];
    const files = readdirSync(path.join(UNITS, 'infantry')).filter(
      (file) => file !== 'index.json',
    );
    for (const file of files) {
      if (turnsAreFree(`infantry/${file}`) !== true) paying.push(file);
    }

    // Arrow IV, Long Tom, Sniper and Thumper (piece or cannon) field guns.
    expect(paying).toHaveLength(145);
    expect(paying).toEqual(
      expect.arrayContaining([
        'clan-field-artillery-arrow-iv.json',
        'field-artillery-thumper.json',
      ]),
    );
    expect(paying).not.toContain(
      'field-gun-platoon-affs-motorized-ac2-3067+.json',
    );
    expect(paying).not.toContain('clan-foot-point-anti-mech-rifle.json');
    expect(files.length - paying.length).toBeGreaterThan(1500);
  });
});
