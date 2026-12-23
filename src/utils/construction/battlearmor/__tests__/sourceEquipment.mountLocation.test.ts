/**
 * One owner for each Battle Armor suit mount's BLK token and editor location,
 * shared by the line parser, the BLK writer and the critical-slot adapter.
 *
 * MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587: `BLKBattleArmorFile.java:215-227`
 * reads `:Body`, `:LA`, `:RA`, `:TU` in that order; `BLKFile.java:1511-1522`
 * writes the same tokens.
 *
 * @spec openspec/changes/complete-designer-journey/specs/unit-services/spec.md
 */
import { formatBattleArmorEquipmentLine } from '@/services/conversion/BlkExportBattleArmor';
import { BattleArmorLocation } from '@/types/construction/UnitLocation';

import {
  battleArmorLocationMountLoc,
  battleArmorMountLocLocation,
  battleArmorMountLocToken,
  parseBattleArmorEquipmentLine,
  type BAMountLoc,
} from '../sourceEquipment';

const SUIT_MOUNTS: readonly [BAMountLoc, string, BattleArmorLocation][] = [
  ['BODY', ':Body', BattleArmorLocation.BODY],
  ['LA', ':LA', BattleArmorLocation.LEFT_ARM],
  ['RA', ':RA', BattleArmorLocation.RIGHT_ARM],
  ['TU', ':TU', BattleArmorLocation.TURRET],
];

describe('Battle Armor suit mount tokens and locations', () => {
  it.each(SUIT_MOUNTS)(
    '%s reads, places and writes as %s in %s',
    (mountLoc, token, location) => {
      expect(battleArmorMountLocToken(mountLoc)).toBe(token);
      expect(battleArmorMountLocLocation(mountLoc)).toBe(location);
      expect(battleArmorLocationMountLoc(location)).toBe(mountLoc);
      const parsed = parseBattleArmorEquipmentLine(`ISSmallLaser${token}`, 0);
      expect(parsed).toMatchObject({ mountLoc, equipName: 'ISSmallLaser' });
      expect(
        formatBattleArmorEquipmentLine({
          id: 'm',
          equipmentId: 'ISSmallLaser',
          name: 'ISSmallLaser',
          location,
          isAPMount: false,
          isTurretMounted: false,
          isModular: false,
        }),
      ).toBe(`ISSmallLaser${token}`);
    },
  );

  it('gives squad, legs and no location no suit mount', () => {
    expect(battleArmorMountLocToken('NONE')).toBe('');
    expect(battleArmorMountLocLocation('NONE')).toBeUndefined();
    for (const location of [
      BattleArmorLocation.SQUAD,
      BattleArmorLocation.LEFT_LEG,
      BattleArmorLocation.RIGHT_LEG,
      undefined,
    ]) {
      expect(battleArmorLocationMountLoc(location)).toBe('NONE');
    }
    expect(parseBattleArmorEquipmentLine('BAJumpJet', 0).mountLoc).toBe('NONE');
  });

  it('reads the first token in Java order and removes every copy of it', () => {
    expect(parseBattleArmorEquipmentLine('X:LA:Body', 0)).toMatchObject({
      mountLoc: 'BODY',
      equipName: 'X:LA',
    });
    expect(parseBattleArmorEquipmentLine('X:LA:LA', 0)).toMatchObject({
      mountLoc: 'LA',
      equipName: 'X',
    });
  });

  it('keeps a written squad line suffix when the mount has no suit location', () => {
    expect(
      formatBattleArmorEquipmentLine({
        id: 'm',
        equipmentId: 'ISSmallLaser:RA',
        name: 'ISSmallLaser:RA',
        location: BattleArmorLocation.SQUAD,
        isAPMount: false,
        isTurretMounted: false,
        isModular: false,
      }),
    ).toBe('ISSmallLaser:RA');
    expect(
      formatBattleArmorEquipmentLine({
        id: 'm',
        equipmentId: 'ISSmallLaser',
        name: 'ISSmallLaser',
        location: BattleArmorLocation.SQUAD,
        isAPMount: false,
        isTurretMounted: true,
        isModular: false,
      }),
    ).toBe('ISSmallLaser:TU');
  });
});
