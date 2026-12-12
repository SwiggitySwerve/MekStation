import type { IMountedEquipmentInstance } from '@/types/equipment/MountedEquipment';

import { TechBase } from '@/types/enums/TechBase';
import { EquipmentCategory as C } from '@/types/equipment/EquipmentCategory';
import {
  calculateTargetingComputerSlots,
  calculateTargetingComputerWeight,
} from '@/utils/equipment/targetingComputerUtils';

import {
  countsTowardTargetingComputer,
  targetingComputerBasis,
} from '../targetingComputerMass';

function mount(
  equipmentId: string,
  category: C,
  weight: number,
  instanceId = equipmentId,
): IMountedEquipmentInstance {
  return {
    equipmentId,
    instanceId,
    name: equipmentId,
    category,
    weight,
    criticalSlots: 1,
    heat: 0,
    techBase: TechBase.INNER_SPHERE,
    isRearMounted: false,
    isRemovable: true,
    isOmniPodMounted: false,
  };
}

// MegaMek 48fcb2f64, WeaponType.java:2925–2926 and MiscType.java:12532–12543.
describe('targeting computer eligibility', () => {
  it.each([
    ['medium-laser', C.ENERGY_WEAPON, true],
    ['ppc', C.ENERGY_WEAPON, true],
    ['ac-10', C.BALLISTIC_WEAPON, true],
    ['gauss-rifle', C.BALLISTIC_WEAPON, true],
    ['lrm-10', C.MISSILE_WEAPON, false],
    ['srm-4', C.MISSILE_WEAPON, false],
    ['long-tom', C.ARTILLERY, false],
    ['machine-gun', C.BALLISTIC_WEAPON, false],
    ['flamer', C.ENERGY_WEAPON, false],
    ['battlemech-taser', C.ENERGY_WEAPON, false],
    ['risclaserpulsemodule', C.MISC_EQUIPMENT, true],
    ['risclaserpulsemodule', C.AMMUNITION, false],
    ['unknown-equipment', C.MISC_EQUIPMENT, false],
  ] as const)('%s mounted as %s', (id, category, eligible) => {
    expect(countsTowardTargetingComputer(id, category)).toBe(eligible);
  });
});

describe('targeting computer mass', () => {
  const medium = mount('medium-laser', C.ENERGY_WEAPON, 1);
  const large = mount('large-laser', C.ENERGY_WEAPON, 5);
  const ac10 = mount('ac-10', C.BALLISTIC_WEAPON, 12);
  const lrm = mount('lrm-10', C.MISSILE_WEAPON, 5);

  it('excludes the ammo bin even when it shares the AC/10 id', () => {
    const bin = mount('ac-10', C.AMMUNITION, 1, 'bin');
    expect(targetingComputerBasis([ac10, bin])).toBe(12);
  });

  it('returns zero for empty and wholly ineligible loadouts', () => {
    expect(targetingComputerBasis([])).toBe(0);
    expect(
      targetingComputerBasis([lrm, mount('srm-4', C.MISSILE_WEAPON, 2)]),
    ).toBe(0);
  });

  it('excludes missiles from mixed loadouts', () => {
    expect(targetingComputerBasis([medium, ac10, lrm])).toBe(13);
    expect(targetingComputerBasis([large, ac10, lrm])).toBe(17);
  });

  it('preserves fractional installed weight until the computer is sized', () => {
    const small = mount('small-laser', C.ENERGY_WEAPON, 0.5);
    expect(targetingComputerBasis([large, medium, small])).toBe(6.5);
  });

  // MegaMek 48fcb2f64, MiscType.java:614–616,1098–1102.
  it('counts repeated mounts once each before technology-specific rounding', () => {
    const second = { ...medium, instanceId: 'second' };
    const tons = targetingComputerBasis([medium, second, large, ac10, lrm]);
    expect(tons).toBe(19);
    for (const [base, weight] of [
      [TechBase.INNER_SPHERE, 5],
      [TechBase.CLAN, 4],
    ] as const) {
      expect(calculateTargetingComputerWeight(tons, base)).toBe(weight);
      expect(calculateTargetingComputerSlots(tons, base)).toBe(weight);
    }
  });
});
