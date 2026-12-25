/**
 * The adapter derives the free-turn identity from the unit data (MegaMek
 * `TurnStep.java:76-79`): BattleArmor and conventional infantry turn free,
 * except infantry carrying field artillery (`ConvInfantry.java:2148`).
 */
import { describe, expect, it, jest } from '@jest/globals';
import { readdirSync } from 'node:fs';
import path from 'node:path';

import { toMovementCapability } from '@/utils/gameplay/adaptedUnitProjection';
import { logger } from '@/utils/logger';

import {
  catalogTurnUnit,
  NOT_CATALOG_UNITS,
  UNITS,
} from './catalogTurnUnit.test-support';

function turnsAreFree(rel: string): boolean | undefined {
  return toMovementCapability(catalogTurnUnit(rel)).turnsAreFree;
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
      (file) => file !== 'index.json' && !NOT_CATALOG_UNITS.has(file),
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

it('takes a hatchet for no gun, without a warning', () => {
  const warn = jest.spyOn(logger, 'warn').mockImplementation(() => undefined);
  const { weapons } = catalogTurnUnit(
    'battlemechs/3-succession-wars/standard/Hatchetman HCT-3F.json',
  );
  expect(weapons.length).toBeGreaterThan(0);
  expect(warn).not.toHaveBeenCalled();
  warn.mockRestore();
});
