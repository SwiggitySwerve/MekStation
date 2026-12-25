/**
 * The adapter derives the free-turn identity from the unit data (MegaMek
 * `TurnStep.java:76-79`): BattleArmor and conventional infantry turn free,
 * except infantry carrying field artillery (`ConvInfantry.java:2148`), which
 * CompendiumAdapter.smallUnits.test.ts checks for the whole catalog.
 */
import { describe, expect, it } from '@jest/globals';

import { toMovementCapability } from '@/utils/gameplay/adaptedUnitProjection';

import { catalogTurnUnit } from './catalogTurnUnit.test-support';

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
});
