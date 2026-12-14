import type { IMountedEquipmentInstance } from '@/types/equipment/MountedEquipment';

import { CockpitType } from '@/types/construction/CockpitType';
import { MechLocation } from '@/types/construction/CriticalSlotAllocation';
import { EngineType } from '@/types/construction/EngineType';
import { GyroType } from '@/types/construction/GyroType';
import { HeatSinkType } from '@/types/construction/HeatSinkType';
import { InternalStructureType } from '@/types/construction/InternalStructureType';
import { TechBase } from '@/types/enums/TechBase';
import { EquipmentCategory } from '@/types/equipment/EquipmentCategory';
import { MechConfiguration } from '@/types/unit/BattleMechInterfaces';

import {
  getEditorMechWeight,
  getEditorMechWeightBreakdown,
  resolveEditorInstallation,
  resolveEditorInstallationBreakdown,
  type EditorWeightSelections,
} from '../editorMechWeight';
import { JumpJetType } from '../movementCalculations';
import {
  getRetainedCombatWeight,
  getRetainedCombatWeightBreakdown,
} from '../retainedCombatWeight';
import {
  getRetainedEquipmentWeight,
  getRetainedEquipmentWeightBreakdown,
  type RetainedEquipmentWeightInput,
} from '../retainedEquipmentWeight';
import {
  getRetainedIndustrialWeight,
  getRetainedIndustrialWeightBreakdown,
} from '../retainedIndustrialWeight';
import {
  getRetainedSystemWeight,
  getRetainedSystemWeightBreakdown,
} from '../retainedSystemWeight';

function makeMount(
  overrides: Partial<IMountedEquipmentInstance> &
    Pick<IMountedEquipmentInstance, 'equipmentId' | 'weight'>,
): IMountedEquipmentInstance {
  return {
    instanceId: overrides.instanceId ?? `${overrides.equipmentId}-1`,
    equipmentId: overrides.equipmentId,
    name: overrides.name ?? overrides.equipmentId,
    category: overrides.category ?? EquipmentCategory.MISC_EQUIPMENT,
    weight: overrides.weight,
    criticalSlots: overrides.criticalSlots ?? 1,
    heat: overrides.heat ?? 0,
    techBase: overrides.techBase ?? TechBase.INNER_SPHERE,
    location: overrides.location ?? MechLocation.LEFT_TORSO,
    slots: overrides.slots ?? [0],
    isRearMounted: overrides.isRearMounted ?? false,
    isRemovable: overrides.isRemovable ?? true,
    isOmniPodMounted: overrides.isOmniPodMounted ?? false,
  };
}

describe('BattleMech retained weight additive breakdown seams (refactor proof)', () => {
  it('splits retained combat misc vs ammo while preserving getRetainedCombatWeight total', () => {
    const input: RetainedEquipmentWeightInput = {
      tonnage: 135,
      engineWeight: 33,
      engineType: EngineType.XL_IS,
      techBase: TechBase.INNER_SPHERE,
      configuration: MechConfiguration.TRIPOD,
      equipment: [],
      criticalSlots: undefined,
      sourceOnlySlots: [
        {
          location: MechLocation.LEFT_ARM,
          slot: 0,
          text: 'CLRotaryAC5 Ammo|CLRotaryAC5 Ammo (OMNIPOD)',
          kind: 'unclassified',
        },
        {
          location: MechLocation.LEFT_LEG,
          slot: 0,
          text: 'ISAntiPersonnelPod',
          kind: 'unclassified',
        },
        {
          location: MechLocation.RIGHT_TORSO,
          slot: 0,
          text: 'Radical Heat Sink System',
          kind: 'unclassified',
        },
        {
          location: MechLocation.RIGHT_TORSO,
          slot: 1,
          text: 'Radical Heat Sink System',
          kind: 'unclassified',
        },
      ],
    };

    const breakdown = getRetainedCombatWeightBreakdown(input);
    expect(breakdown).toEqual({ miscEquipment: 4.5, ammo: 2 });
    expect(breakdown.miscEquipment + breakdown.ammo).toBe(
      getRetainedCombatWeight(input),
    );
  });

  it('splits retained industrial misc vs ammo while preserving getRetainedIndustrialWeight total', () => {
    const input: RetainedEquipmentWeightInput = {
      tonnage: 50,
      engineWeight: 10,
      engineType: EngineType.ICE,
      techBase: TechBase.INNER_SPHERE,
      configuration: MechConfiguration.BIPED,
      equipment: [],
      criticalSlots: undefined,
      sourceOnlySlots: [
        {
          location: MechLocation.LEFT_TORSO,
          slot: 0,
          text: 'IS Ammo Nail/Rivet - Full',
          kind: 'unclassified',
        },
        {
          location: MechLocation.RIGHT_TORSO,
          slot: 0,
          text: 'ISFluidGun Ammo',
          kind: 'unclassified',
        },
        {
          location: MechLocation.CENTER_TORSO,
          slot: 0,
          text: 'Cargo:SIZE:2.0',
          kind: 'unclassified',
        },
        {
          location: MechLocation.CENTER_TORSO,
          slot: 1,
          text: 'Cargo:SIZE:2.0',
          kind: 'unclassified',
        },
        {
          location: MechLocation.LEFT_ARM,
          slot: 0,
          text: 'LAM Fuel Tank',
          kind: 'unclassified',
        },
      ],
    };

    const breakdown = getRetainedIndustrialWeightBreakdown(input);
    expect(breakdown).toEqual({ miscEquipment: 3, ammo: 2 });
    expect(breakdown.miscEquipment + breakdown.ammo).toBe(
      getRetainedIndustrialWeight(input),
    );
  });

  it('splits armored components, turret misc, power amplifiers, industrial and combat while preserving getRetainedSystemWeight', () => {
    const mediumLaser = makeMount({
      equipmentId: 'medium-laser',
      name: 'Medium Laser',
      category: EquipmentCategory.ENERGY_WEAPON,
      weight: 1,
      location: MechLocation.HEAD,
      slots: [4],
    });
    const heavyLaser = makeMount({
      equipmentId: 'large-laser',
      name: 'Large Laser',
      category: EquipmentCategory.ENERGY_WEAPON,
      weight: 5,
      location: MechLocation.RIGHT_TORSO,
      slots: [0, 1],
    });
    const input: RetainedEquipmentWeightInput = {
      tonnage: 50,
      engineWeight: 10,
      engineType: EngineType.ICE,
      techBase: TechBase.INNER_SPHERE,
      configuration: MechConfiguration.BIPED,
      equipment: [mediumLaser, heavyLaser],
      originalEquipment: [mediumLaser, heavyLaser],
      criticalSlots: {
        HEAD: [
          'Life Support',
          'Sensors',
          'Cockpit (ARMORED)',
          'ISHeadTurret',
          'Medium Laser (T) (ARMORED)',
          'Life Support',
        ],
      },
      sourceOnlySlots: [
        {
          location: MechLocation.LEFT_TORSO,
          slot: 0,
          text: 'IS Ammo Nail/Rivet - Full',
          kind: 'unclassified',
        },
        {
          location: MechLocation.LEFT_LEG,
          slot: 0,
          text: 'ISAntiPersonnelPod',
          kind: 'unclassified',
        },
      ],
    };

    const breakdown = getRetainedSystemWeightBreakdown(input);
    // Cockpit (ARMORED) = 1.0 + Medium Laser (ARMORED) = 0.5 -> 1.5 armoredComponents
    // Head turret carrying 1t ML -> ceilToHalfTon(1/10) = 0.5 turret misc
    // A-Pod -> 0.5 combat misc -> total miscEquipment = 1.0
    // Nail/Rivet ammo -> 1.0 ammo
    // ICE with 6t energy weapons -> ceilToHalfTon(6/10) = 1.0 powerAmplifiers
    expect(breakdown).toEqual({
      miscEquipment: 1,
      ammo: 1,
      powerAmplifiers: 1,
      armoredComponents: 1.5,
    });
    expect(
      breakdown.miscEquipment +
        breakdown.ammo +
        breakdown.powerAmplifiers +
        breakdown.armoredComponents,
    ).toBe(getRetainedSystemWeight(input));
  });

  it('preserves getRetainedEquipmentWeight, resolveEditorInstallation, and getEditorMechWeight totals and shapes', () => {
    const laser = makeMount({
      equipmentId: 'medium-laser',
      name: 'Medium Laser',
      category: EquipmentCategory.ENERGY_WEAPON,
      weight: 1,
      location: MechLocation.RIGHT_TORSO,
      slots: [0],
    });
    const selections: EditorWeightSelections = {
      engineType: EngineType.ICE,
      engineRating: 150,
      gyroType: GyroType.STANDARD,
      internalStructureType: InternalStructureType.INDUSTRIAL,
      cockpitType: CockpitType.INDUSTRIAL,
      heatSinkType: HeatSinkType.SINGLE,
      heatSinkCount: 0,
      jumpMP: 0,
      techBase: TechBase.INNER_SPHERE,
      equipment: [laser],
      bvContext: {
        source: {
          id: 'test-mech',
          chassis: 'Test',
          techBase: 'INNER_SPHERE',
          tonnage: 50,
          criticalSlots: {
            HEAD: ['Cockpit (ARMORED)'],
          },
        },
        types: {
          engineType: EngineType.ICE,
          gyroType: GyroType.STANDARD,
          cockpitType: CockpitType.INDUSTRIAL,
          internalStructureType: InternalStructureType.INDUSTRIAL,
          armorType: 'STANDARD' as never,
          heatSinkType: HeatSinkType.SINGLE,
        },
        equipment: [laser],
        sourceOnlySlots: [
          {
            location: MechLocation.LEFT_TORSO,
            slot: 0,
            text: 'UMU',
            kind: 'mobility',
          },
          {
            location: MechLocation.RIGHT_TORSO,
            slot: 2,
            text: 'ISFluidGun Ammo',
            kind: 'unclassified',
          },
        ],
      },
    };

    const retainedInput: RetainedEquipmentWeightInput = {
      tonnage: 50,
      engineWeight: 11,
      engineType: EngineType.ICE,
      techBase: TechBase.INNER_SPHERE,
      configuration: MechConfiguration.BIPED,
      equipment: [laser],
      originalEquipment: [laser],
      sourceOnlySlots: selections.bvContext!.sourceOnlySlots!,
      criticalSlots: selections.bvContext!.source.criticalSlots,
    };

    const retBase = getRetainedEquipmentWeight(
      retainedInput,
      0,
      JumpJetType.STANDARD,
    );
    const retBreak = getRetainedEquipmentWeightBreakdown(
      retainedInput,
      0,
      JumpJetType.STANDARD,
    );
    expect(retBreak.retainedEquipmentWeight).toBe(
      retBase.retainedEquipmentWeight,
    );
    expect(retBreak.jets).toEqual(retBase.jets);
    expect(
      retBreak.terms.miscEquipment +
        retBreak.terms.ammo +
        retBreak.terms.powerAmplifiers +
        retBreak.terms.armoredComponents,
    ).toBe(retBase.retainedEquipmentWeight);

    const installBase = resolveEditorInstallation(
      50,
      selections,
      MechConfiguration.BIPED,
    );
    const installBreak = resolveEditorInstallationBreakdown(
      50,
      selections,
      MechConfiguration.BIPED,
    );
    expect(installBase).toEqual({
      engineWeight: installBreak.engineWeight,
      retainedEquipmentWeight: installBreak.retainedEquipmentWeight,
      components: installBreak.components,
    });
    expect(installBreak.retainedTerms).toEqual({
      miscEquipment: 0.5, // 1 UMU on 50t mech = 0.5t
      ammo: 1, // ISFluidGun Ammo = 1t
      powerAmplifiers: 0.5, // 1t energy weapon on ICE -> 0.5t
      armoredComponents: 1, // Armored cockpit = 1t
    });

    const mechBase = getEditorMechWeight(
      50,
      selections,
      5,
      MechConfiguration.BIPED,
    );
    const mechBreak = getEditorMechWeightBreakdown(
      50,
      selections,
      5,
      MechConfiguration.BIPED,
    );
    expect(mechBreak.weights).toEqual(mechBase.weights);
    expect(mechBreak.heatSinkSummary).toEqual(mechBase.heatSinkSummary);
    expect(mechBreak.jumpJetSlots).toBe(mechBase.jumpJetSlots);
    expect(mechBreak.retainedTerms).toEqual(installBreak.retainedTerms);
  });
});
