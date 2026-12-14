import { BattleArmorLocation } from '@/types/construction/UnitLocation';
import { BAArmorType } from '@/types/unit/BattleArmorInterfaces';
import {
  ManipulatorType,
  type IBattleArmorMountedEquipment,
} from '@/types/unit/PersonnelInterfaces';
import {
  stripBattleArmorMountQualifiers,
  syncBattleArmorFromArmorCode,
  syncBattleArmorFromTypedArmor,
  syncBattleArmorManipulatorEquipment,
} from '@/utils/construction/battlearmor/libraryMapping';

describe('battlearmor/libraryMapping', () => {
  // Pinned MegaMek 48fcb2f64: EquipmentType.java:113-123, BattleArmor.java:1604-1638
  it('preserves native subtype codes (29, 30, 32) on no-op same-type sync and switches to canonical code on type change', () => {
    expect(
      syncBattleArmorFromTypedArmor(BAArmorType.STANDARD, 29),
    ).toMatchObject({
      armorType: 29,
      baArmorType: BAArmorType.STANDARD,
      hasStealthSystem: false,
    });
    expect(
      syncBattleArmorFromTypedArmor(BAArmorType.STEALTH_BASIC, 32),
    ).toMatchObject({
      armorType: 32,
      baArmorType: BAArmorType.STEALTH_BASIC,
      hasStealthSystem: true,
      stealthType: BAArmorType.STEALTH_BASIC,
    });
    expect(
      syncBattleArmorFromTypedArmor(BAArmorType.STEALTH_IMPROVED, 32),
    ).toMatchObject({
      armorType: 33,
      baArmorType: BAArmorType.STEALTH_IMPROVED,
      hasStealthSystem: true,
      stealthType: BAArmorType.STEALTH_IMPROVED,
    });
    expect(
      syncBattleArmorFromTypedArmor(BAArmorType.STANDARD, 35),
    ).toMatchObject({
      armorType: 28,
      baArmorType: BAArmorType.STANDARD,
      hasFireResistantArmor: false,
    });
  });

  it('maps every pinned numeric BA armor code and falls back safely for unknown codes', () => {
    expect(syncBattleArmorFromArmorCode(31)).toMatchObject({
      armorType: 31,
      baArmorType: BAArmorType.STEALTH_BASIC,
      hasStealthSystem: true,
    });
    expect(syncBattleArmorFromArmorCode(37)).toMatchObject({
      armorType: 37,
      baArmorType: BAArmorType.REFLECTIVE,
      hasStealthSystem: false,
      hasMimeticArmor: false,
      hasFireResistantArmor: false,
    });
    expect(syncBattleArmorFromArmorCode(38)).toMatchObject({
      armorType: 38,
      baArmorType: BAArmorType.REACTIVE,
    });
    expect(syncBattleArmorFromArmorCode(999)).toMatchObject({
      armorType: 999,
      baArmorType: BAArmorType.STANDARD,
      hasStealthSystem: false,
    });
  });

  it('strips only requested location/APM qualifiers while preserving DWP, SSWM, Shots, and SIZE', () => {
    expect(
      stripBattleArmorMountQualifiers('CLBASRM2:Body:DWP:Shots4#:SIZE:2:APM', {
        location: true,
      }),
    ).toBe('CLBASRM2:DWP:Shots4#:SIZE:2:APM');
    expect(
      stripBattleArmorMountQualifiers('InfantryAssaultRifle:APM:LA', {
        apm: true,
      }),
    ).toBe('InfantryAssaultRifle:LA');
  });

  it('removes only conflicting manipulator mounts on the edited arm while keeping weapons and opposite-arm claws', () => {
    const mounts: IBattleArmorMountedEquipment[] = [
      {
        id: '1',
        equipmentId: 'BABattleClaw',
        name: 'BABattleClaw',
        location: BattleArmorLocation.LEFT_ARM,
        isAPMount: false,
        isTurretMounted: false,
        isModular: false,
      },
      {
        id: '2',
        equipmentId: 'BABattleClawVibro',
        name: 'BABattleClawVibro',
        location: BattleArmorLocation.RIGHT_ARM,
        isAPMount: false,
        isTurretMounted: false,
        isModular: false,
      },
      {
        id: '3',
        equipmentId: 'CLBAAPGaussRifle',
        name: 'CLBAAPGaussRifle',
        location: BattleArmorLocation.LEFT_ARM,
        isAPMount: false,
        isTurretMounted: false,
        isModular: false,
      },
    ];

    // Same manipulator on left arm keeps original mount row
    expect(
      syncBattleArmorManipulatorEquipment(
        mounts,
        BattleArmorLocation.LEFT_ARM,
        ManipulatorType.BATTLE,
      ).map((m) => m.id),
    ).toEqual(['1', '2', '3']);

    // Changing left arm removes only left-arm claw, preserving right-arm claw and left-arm weapon
    expect(
      syncBattleArmorManipulatorEquipment(
        mounts,
        BattleArmorLocation.LEFT_ARM,
        ManipulatorType.NONE,
      ).map((m) => m.id),
    ).toEqual(['2', '3']);
  });
});
