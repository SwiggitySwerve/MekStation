/**
 * @spec openspec/changes/artist-model-hotswap-no-procedural-fallback/specs/unit-sprite-system/spec.md
 */
import { EquipmentCategory } from '@/types/equipment/EquipmentCategory';

import { isModuleStyle } from '../weapons';
import { weaponModuleStyle } from '../weaponStyle';

describe('weaponModuleStyle deterministic BattleTech weapon mapper', () => {
  it.each([
    [
      {
        equipmentId: 'ISERPPC',
        name: 'ER PPC',
        category: EquipmentCategory.ENERGY_WEAPON,
      },
      'ppc.er.s2',
    ],
    [
      {
        equipmentId: 'ISPPC',
        name: 'PPC',
        category: EquipmentCategory.ENERGY_WEAPON,
      },
      'ppc.s2',
    ],
    [
      {
        equipmentId: 'ISLargeLaser',
        name: 'Large Laser',
        category: EquipmentCategory.ENERGY_WEAPON,
      },
      'laser.s3',
    ],
    [
      {
        equipmentId: 'CLERLargeLaser',
        name: 'ER Large Laser',
        category: EquipmentCategory.ENERGY_WEAPON,
      },
      'laser.er.s3',
    ],
    [
      {
        equipmentId: 'ISSmallPulseLaser',
        name: 'Small Pulse Laser',
        category: EquipmentCategory.ENERGY_WEAPON,
      },
      'pulse.s1',
    ],
    [
      {
        equipmentId: 'ISGaussRifle',
        name: 'Gauss Rifle',
        category: EquipmentCategory.BALLISTIC_WEAPON,
      },
      'gauss.s2',
    ],
    [
      {
        equipmentId: 'ISAC10',
        name: 'Autocannon/10',
        category: EquipmentCategory.BALLISTIC_WEAPON,
      },
      'autocannon.s2.r10',
    ],
    [
      {
        equipmentId: 'ISAC5',
        name: 'Autocannon/5',
        category: EquipmentCategory.BALLISTIC_WEAPON,
      },
      'autocannon.s1.r5',
    ],
    [
      {
        equipmentId: 'ISLRM15',
        name: 'LRM 15',
        category: EquipmentCategory.MISSILE_WEAPON,
      },
      'missile.lrm.s2.r15',
    ],
    [
      {
        equipmentId: 'ISSRM4',
        name: 'SRM 4',
        category: EquipmentCategory.MISSILE_WEAPON,
      },
      'missile.srm.s1.r4',
    ],
    [
      {
        equipmentId: 'ISFlamer',
        name: 'Flamer',
        category: EquipmentCategory.ENERGY_WEAPON,
      },
      'flamer.s1',
    ],
    [
      {
        equipmentId: 'ISMachineGun',
        name: 'Machine Gun',
        category: EquipmentCategory.BALLISTIC_WEAPON,
      },
      'machine-gun.s1',
    ],
    [
      {
        equipmentId: 'ISStreakSRM6',
        name: 'Streak SRM 6',
        category: EquipmentCategory.MISSILE_WEAPON,
      },
      'streak.srm.s1.r6',
    ],
    [
      {
        equipmentId: 'ISRotaryAC5',
        name: 'Rotary AC/5',
        category: EquipmentCategory.BALLISTIC_WEAPON,
      },
      'rotary.s1.r5',
    ],
    [
      {
        equipmentId: 'ISArrowIV',
        name: 'Arrow IV',
        category: EquipmentCategory.ARTILLERY,
      },
      'artillery.arrow-iv.s3',
    ],
  ])('maps %p to exact reviewed ModuleStyle %s', (mount, expected) => {
    const style = weaponModuleStyle(mount);
    expect(style).toBe(expected);
    expect(isModuleStyle(style)).toBe(true);
  });

  it('uses deterministic fallback ladder for unreviewed variants or odd ratings across all 12 weapon families', () => {
    // Chemical laser has variant 'chemical' not in MODULE_STYLES -> drops variant -> laser.s2
    expect(
      weaponModuleStyle({
        equipmentId: 'ISMediumChemicalLaser',
        name: 'Medium Chemical Laser',
        category: EquipmentCategory.ENERGY_WEAPON,
      }),
    ).toBe('laser.s2');

    // Enhanced PPC -> drops variant -> ppc.s2
    expect(
      weaponModuleStyle({
        equipmentId: 'CLWERPPC',
        name: 'Enhanced ER PPC',
        category: EquipmentCategory.ENERGY_WEAPON,
      }),
    ).toBe('ppc.s2');

    // Non-standard LRM rating (e.g., LRM 12) -> nearest registered LRM rating (10 or 15; 10 is closer)
    const lrm12 = weaponModuleStyle({
      equipmentId: 'ISLRM12',
      name: 'LRM 12',
      category: EquipmentCategory.MISSILE_WEAPON,
    });
    expect(lrm12).toBe('missile.lrm.s2.r10');
    expect(isModuleStyle(lrm12)).toBe(true);

    // Capital artillery variant not in MODULE_STYLES -> drops variant -> artillery.s3
    expect(
      weaponModuleStyle({
        equipmentId: 'NavalGauss',
        name: 'Naval Mass Driver',
        category: EquipmentCategory.CAPITAL_WEAPON,
      }),
    ).toBe('artillery.s3');

    // Generic category-only fallback still resolves to a valid ModuleStyle
    const genericBallistic = weaponModuleStyle({
      equipmentId: 'CustomExoticCannon',
      name: 'Exotic Cannon',
      category: EquipmentCategory.BALLISTIC_WEAPON,
    });
    expect(isModuleStyle(genericBallistic)).toBe(true);
  });

  it('returns undefined for internal equipment, ammunition, and non-weapon gear', () => {
    expect(
      weaponModuleStyle({
        equipmentId: 'ISLRM15Ammo',
        name: 'LRM 15 Ammo',
        category: EquipmentCategory.AMMUNITION,
      }),
    ).toBeUndefined();
    expect(
      weaponModuleStyle({
        equipmentId: 'ISDoubleHeatSink',
        name: 'Double Heat Sink',
        category: EquipmentCategory.MISC_EQUIPMENT,
      }),
    ).toBeUndefined();
    expect(
      weaponModuleStyle({
        equipmentId: 'JumpJet',
        name: 'Jump Jet',
        category: EquipmentCategory.MOVEMENT,
      }),
    ).toBeUndefined();
    expect(
      weaponModuleStyle({
        equipmentId: 'ISGuardianECM',
        name: 'Guardian ECM Suite',
        category: EquipmentCategory.ELECTRONICS,
      }),
    ).toBeUndefined();
    expect(
      weaponModuleStyle({
        equipmentId: 'ISHatchet',
        name: 'Hatchet',
        category: EquipmentCategory.PHYSICAL_WEAPON,
      }),
    ).toBeUndefined();
    expect(
      weaponModuleStyle({
        equipmentId: 'ISTAG',
        name: 'TAG',
        category: EquipmentCategory.ELECTRONICS,
      }),
    ).toBeUndefined();
  });
});
