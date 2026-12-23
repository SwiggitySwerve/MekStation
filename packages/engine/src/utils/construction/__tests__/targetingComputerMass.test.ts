import type { IMountedEquipmentInstance } from '@/types/equipment/MountedEquipment';

import { formulaEvaluator } from '@/services/equipment/FormulaEvaluator';
import { VARIABLE_EQUIPMENT_FORMULAS } from '@/services/equipment/variableEquipmentFormulas';
import { TechBase } from '@/types/enums/TechBase';
import { EquipmentCategory as C } from '@/types/equipment/EquipmentCategory';
import { ceilDivide } from '@/types/equipment/VariableEquipment';
import {
  calculateTargetingComputerCost,
  calculateTargetingComputerSlots,
  calculateTargetingComputerWeight,
} from '@/utils/equipment/targetingComputerUtils';

import {
  countsTowardTargetingComputer,
  targetingComputerBasis,
  targetingComputerTonnage,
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

  // MegaMek 48fcb2f64: MiscType.java:614-616,12539-12544; RoundWeight.java:59-60,119-121,186-188.
  it('truncates sub-gram binary64 weapon-sum noise before whole-ton ceiling while preserving real excess', () => {
    let clanSum = 0;
    for (let i = 0; i < 25; i++) clanSum += 0.2; // 5.000000000000002
    let isSum = 0;
    for (let i = 0; i < 20; i++) isSum += 0.2; // 4.000000000000001

    expect(
      formulaEvaluator.evaluate(
        VARIABLE_EQUIPMENT_FORMULAS['targeting-computer-clan'].weight,
        { directFireWeaponTonnage: clanSum },
      ),
    ).toBe(1);
    expect(
      formulaEvaluator.evaluate(
        VARIABLE_EQUIPMENT_FORMULAS['targeting-computer-is'].weight,
        { directFireWeaponTonnage: isSum },
      ),
    ).toBe(1);

    expect(calculateTargetingComputerWeight(clanSum, TechBase.CLAN)).toBe(1);
    expect(calculateTargetingComputerSlots(clanSum, TechBase.CLAN)).toBe(1);
    expect(calculateTargetingComputerCost(clanSum, TechBase.CLAN)).toBe(10000);

    expect(calculateTargetingComputerWeight(isSum, TechBase.INNER_SPHERE)).toBe(
      1,
    );
    expect(calculateTargetingComputerSlots(isSum, TechBase.INNER_SPHERE)).toBe(
      1,
    );
    expect(calculateTargetingComputerCost(isSum, TechBase.INNER_SPHERE)).toBe(
      10000,
    );

    // Real positive excess (>= 1 gram in quotient) and genuine steps still step up
    expect(calculateTargetingComputerWeight(5.000005, TechBase.CLAN)).toBe(2);
    expect(calculateTargetingComputerWeight(5.005, TechBase.CLAN)).toBe(2);
    expect(
      calculateTargetingComputerWeight(4.000004, TechBase.INNER_SPHERE),
    ).toBe(2);
    expect(calculateTargetingComputerWeight(4.005, TechBase.INNER_SPHERE)).toBe(
      2,
    );

    // Non-mass generic CEIL_DIVIDE without opt-in keeps exact raw Math.ceil behavior
    expect(
      formulaEvaluator.evaluate(ceilDivide('count', 5), { count: clanSum }),
    ).toBe(2);

    // Shared pure owner agrees across exact, noisy, positive-excess, and zero inputs
    expect(targetingComputerTonnage(clanSum, true)).toBe(1);
    expect(targetingComputerTonnage(isSum, false)).toBe(1);
    expect(targetingComputerTonnage(5.000005, true)).toBe(2);
    expect(targetingComputerTonnage(4.000004, false)).toBe(2);
    expect(targetingComputerTonnage(0, true)).toBe(0);
    expect(targetingComputerTonnage(-1, false)).toBe(0);
  });
});
