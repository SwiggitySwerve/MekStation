/**
 * BlkParserService — parse() of one BLK fixture per unit type
 *
 * Verifies the mapped unit type and the key document fields of each fixture.
 */

import { UnitType } from '../../../types/unit/BattleMechInterfaces';
import { BlkParserService } from '../BlkParserService';
import {
  VEHICLE_BLK,
  VTOL_BLK,
  AERO_BLK,
  CONV_FIGHTER_BLK,
  BATTLEARMOR_BLK,
  INFANTRY_BLK,
  PROTOMECH_BLK,
  WARSHIP_BLK,
} from './BlkParserServiceDispatch.test-helpers';

/** Parses BLK text and returns its document; fails the test on a parse error. */
function documentOf(blk: string) {
  const result = new BlkParserService().parse(blk);
  if (!result.success) throw new Error(result.error.errors.join('; '));
  return result.data.document;
}

describe('BlkParserService.parse per unit type', () => {
  // ------ Vehicle --------------------------------------------------------

  it('parses Tank BLK with correct fields', () => {
    const v = documentOf(VEHICLE_BLK);
    expect(v.mappedUnitType).toBe(UnitType.VEHICLE);
    expect(v.name).toBe('Manticore Heavy Tank');
    expect(v.tonnage).toBe(60);
    expect(v.cruiseMP).toBe(4);
    expect(v.motionType).toBe('Tracked');
    expect(v.type).toBe('IS Level 1');
    expect(v.unitType).toBe('Tank');
    // Armor array: Front, Right, Left, Rear, Turret
    expect(v.armor).toHaveLength(5);
    expect(v.armor[0]).toBe(42);
    // Equipment extracted
    expect(v.equipmentByLocation['Turret']).toContain('LRM 10');
  });

  it('parses VTOL BLK', () => {
    const doc = documentOf(VTOL_BLK);
    expect(doc.mappedUnitType).toBe(UnitType.VTOL);
    expect(doc.unitType).toBe('VTOL');
    expect(doc.name).toBe('Warrior Attack Helicopter');
  });

  // ------ Aerospace ------------------------------------------------------

  it('parses Aero BLK with correct fields', () => {
    const a = documentOf(AERO_BLK);
    expect(a.mappedUnitType).toBe(UnitType.AEROSPACE);
    expect(a.name).toBe('Shilone');
    expect(a.tonnage).toBe(65);
    expect(a.safeThrust).toBe(6);
    expect(a.fuel).toBe(400);
    expect(a.heatsinks).toBe(20);
    // Armor [Nose, LW, RW, Aft]
    expect(a.armor).toHaveLength(4);
    expect(a.armor[0]).toBe(60);
    expect(a.equipmentByLocation['Nose']).toContain('LRM 20');
  });

  it('parses ConvFighter BLK', () => {
    const doc = documentOf(CONV_FIGHTER_BLK);
    expect(doc.mappedUnitType).toBe(UnitType.CONVENTIONAL_FIGHTER);
    expect(doc.unitType).toBe('ConvFighter');
  });

  // ------ Battle Armor ---------------------------------------------------

  it('parses BattleArmor BLK with correct fields', () => {
    const ba = documentOf(BATTLEARMOR_BLK);
    expect(ba.mappedUnitType).toBe(UnitType.BATTLE_ARMOR);
    expect(ba.name).toBe('Elemental Battle Armor');
    expect(ba.trooperCount).toBe(5);
    expect(ba.chassis).toBe('biped');
    expect(ba.motionType).toBe('Jump');
    expect(ba.jumpingMP).toBe(3);
    expect(ba.armor[0]).toBe(10);
    expect(ba.type).toMatch(/^Clan /);
    expect(ba.equipmentByLocation['Point']).toContain('CLBAMG:RA');
  });

  // ------ Infantry -------------------------------------------------------

  it('parses Infantry BLK with correct fields', () => {
    const inf = documentOf(INFANTRY_BLK);
    expect(inf.mappedUnitType).toBe(UnitType.INFANTRY);
    expect(inf.name).toBe('Clan Heavy Foot Infantry');
    expect(inf.squadSize).toBe(5);
    expect(inf.squadn).toBe(1);
    expect(inf.primary).toBe('InfantryClanMauserIICIAS');
    expect(inf.motionType).toBe('Leg');
    expect(inf.type).toMatch(/^Clan /);
    expect(inf.armorKit).toBe('ClanKit');
  });

  // ------ ProtoMech ------------------------------------------------------

  it('parses ProtoMech BLK with correct fields', () => {
    const proto = documentOf(PROTOMECH_BLK);
    expect(proto.mappedUnitType).toBe(UnitType.PROTOMECH);
    expect(proto.name).toBe('Roc');
    expect(proto.tonnage).toBe(7);
    expect(proto.cruiseMP).toBe(5);
    expect(proto.jumpingMP).toBe(5);
    // motionType is the SoT for chassis configuration at the BLK boundary;
    // a non-Glider Roc parses with motionType "Biped".
    expect(proto.motionType?.toLowerCase()).not.toBe('glider');
    expect(proto.type).toMatch(/^Clan /);
    // armor array: Head, Torso, L Arm, R Arm, Legs
    expect(proto.armor).toHaveLength(5);
    expect(proto.equipmentByLocation['Main Gun']).toContain(
      'CLHeavyMediumLaser',
    );
  });

  // ------ Capital ship ---------------------------------------------------

  it('parses Warship BLK as a WarShip', () => {
    const doc = documentOf(WARSHIP_BLK);
    expect(doc.mappedUnitType).toBe(UnitType.WARSHIP);
    expect(doc.unitType).toBe('Warship');
    expect(doc.name).toBe('Fredasa');
  });

  // ------ Parse failure --------------------------------------------------

  it('returns success=false when BLK content is malformed', () => {
    const result = new BlkParserService().parse('<UnitType>Tank</UnitType>');
    // Missing required Name / year / tonnage — should fail
    expect(result.success).toBe(false);
  });
});
