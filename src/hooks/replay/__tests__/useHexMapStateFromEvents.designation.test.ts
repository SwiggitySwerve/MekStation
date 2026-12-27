/**
 * The short name printed on a map counter, in a live battle and in a replay.
 * Infantry and battle armor names carry their weapon and squad size in
 * brackets; the short name must not cut into one.
 */
import { UnitType } from '@/types/unit/BattleMechInterfaces';

import {
  localToken,
  replayToken,
} from './useHexMapStateFromEvents.test-helpers';

it.each([
  ['Foot Platoon (Rifle)', UnitType.INFANTRY, 'FP'],
  ['Foot Platoon (Rifle) 1', UnitType.INFANTRY, 'FP1'],
  ['Jump Platoon (CCAF) (SRM 3045+)', UnitType.INFANTRY, 'JP'],
  ['Elemental Battle Armor [Laser](Sqd5)', UnitType.BATTLE_ARMOR, 'EBA'],
  ['IS Standard Battle Armor [Laser](Sqd4)', UnitType.BATTLE_ARMOR, 'ISBA'],
  // Other unit types keep every word.
  ['Atlas AS7-D', UnitType.BATTLEMECH, 'AAD'],
  ['Schrek PPC Carrier (Armor)', UnitType.VEHICLE, 'SPC('],
])('%s (%s) reads %s on the map', (name, unitType, expected) => {
  expect(localToken({ name, unitType }).designation).toBe(expected);
  expect(replayToken({ name, unitType }).designation).toBe(expected);
});
