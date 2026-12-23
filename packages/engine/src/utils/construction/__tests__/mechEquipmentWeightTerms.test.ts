import type { IMountedEquipmentInstance } from '@/types/equipment/MountedEquipment';

import { ArmorTypeEnum } from '@/types/construction/ArmorType';
import { CockpitType } from '@/types/construction/CockpitType';
import { MechLocation } from '@/types/construction/CriticalSlotAllocation';
import { EngineType } from '@/types/construction/EngineType';
import { GyroType } from '@/types/construction/GyroType';
import { HeatSinkType } from '@/types/construction/HeatSinkType';
import { InternalStructureType } from '@/types/construction/InternalStructureType';
import { TechBase } from '@/types/enums/TechBase';
import { EquipmentCategory } from '@/types/equipment/EquipmentCategory';
import { MechConfiguration } from '@/types/unit/BattleMechInterfaces';
import { makeMount } from '@/utils/construction/__tests__/mechEquipmentWeightTerms.test-helpers';
import { getEquipmentPayloadWeight } from '@/utils/equipment/equipmentWeightAccounting';

import {
  getEditorMechWeight,
  getEditorMechWeightBreakdown,
  type EditorWeightSelections,
} from '../editorMechWeight';
import {
  classifyMechMountedEquipmentTerm,
  getMechCarryingSpaceWeight,
  measureMechInstalledMass,
  projectMechPayloadWeightTerms,
} from '../mechEquipmentWeightTerms';

describe('mechEquipmentWeightTerms', () => {
  describe('classifyMechMountedEquipmentTerm', () => {
    it('classifies fire weapons as weapon and physical weapons as miscEquipment', () => {
      expect(
        classifyMechMountedEquipmentTerm(
          makeMount({
            equipmentId: 'medium-laser',
            category: EquipmentCategory.ENERGY_WEAPON,
            weight: 1,
          }),
        ),
      ).toBe('weapon');
      expect(
        classifyMechMountedEquipmentTerm(
          makeMount({
            equipmentId: 'ac-10',
            category: EquipmentCategory.BALLISTIC_WEAPON,
            weight: 12,
          }),
        ),
      ).toBe('weapon');
      expect(
        classifyMechMountedEquipmentTerm(
          makeMount({
            equipmentId: 'srm-6',
            category: EquipmentCategory.MISSILE_WEAPON,
            weight: 3,
          }),
        ),
      ).toBe('weapon');
      expect(
        classifyMechMountedEquipmentTerm(
          makeMount({
            equipmentId: 'hatchet',
            category: EquipmentCategory.PHYSICAL_WEAPON,
            weight: 3,
          }),
        ),
      ).toBe('miscEquipment');
      expect(
        classifyMechMountedEquipmentTerm(
          makeMount({
            equipmentId: 'sword',
            category: EquipmentCategory.PHYSICAL_WEAPON,
            weight: 2.5,
          }),
        ),
      ).toBe('miscEquipment');
    });

    it('respects mounted identity for Java WeaponType items categorized as Electronics or Misc Equipment', () => {
      for (const id of [
        'tag',
        'clan-tag',
        'light-tag',
        'clan-light-tag',
        'c3-master',
        'c3-boosted-master',
      ]) {
        expect(
          classifyMechMountedEquipmentTerm(
            makeMount({
              equipmentId: id,
              category: EquipmentCategory.ELECTRONICS,
              weight: 1,
            }),
          ),
        ).toBe('weapon');
      }

      for (const id of [
        'c3emergencymaster',
        'c3-slave',
        'c3i',
        'targeting-computer',
        'guardian-ecm',
        'beagle-active-probe',
      ]) {
        expect(
          classifyMechMountedEquipmentTerm(
            makeMount({
              equipmentId: id,
              category: EquipmentCategory.ELECTRONICS,
              weight: 1.5,
            }),
          ),
        ).toBe('miscEquipment');
      }

      for (const id of [
        'b-pod',
        'm-pod',
        'risc-apds',
        'vehicular-grenade-launcher',
        'ams',
        'clan-ams',
        'laser-ams',
        'clan-laser-ams',
      ]) {
        expect(
          classifyMechMountedEquipmentTerm(
            makeMount({
              equipmentId: id,
              category: EquipmentCategory.MISC_EQUIPMENT,
              weight: 1,
            }),
          ),
        ).toBe('weapon');
      }

      // Case/whitespace normalization on mounted ID
      expect(
        classifyMechMountedEquipmentTerm(
          makeMount({
            equipmentId: '  B-Pod ',
            category: EquipmentCategory.MISC_EQUIPMENT,
            weight: 1,
          }),
        ),
      ).toBe('weapon');
    });

    it('classifies ammunition and Coolant Pod (AmmoType.java:15410-15423) as ammo', () => {
      expect(
        classifyMechMountedEquipmentTerm(
          makeMount({
            equipmentId: 'ammo-srm-6',
            category: EquipmentCategory.AMMUNITION,
            weight: 1,
          }),
        ),
      ).toBe('ammo');
      expect(
        classifyMechMountedEquipmentTerm(
          makeMount({
            equipmentId: 'coolant-pod',
            category: EquipmentCategory.MISC_EQUIPMENT,
            weight: 1,
          }),
        ),
      ).toBe('ammo');
      expect(
        classifyMechMountedEquipmentTerm(
          makeMount({
            equipmentId: 'coolant-pod-registry',
            category: EquipmentCategory.AMMUNITION,
            weight: 1,
          }),
        ),
      ).toBe('ammo');
    });

    it('excludes component-weight-managed sinks, jumps, structure and armor slots from payload', () => {
      for (const id of [
        'single-heat-sink',
        'double-heat-sink',
        'clan-double-heat-sink',
        'compact-heat-sink',
        'laser-heat-sink',
        'jump-jet-medium',
        'improved-jump-jet-heavy',
        'internal-structure-slot-endo-steel',
        'armor-slot-ferro-fibrous',
      ]) {
        expect(
          classifyMechMountedEquipmentTerm(
            makeMount({
              equipmentId: id,
              category: EquipmentCategory.MISC_EQUIPMENT,
              weight: 1,
              isRemovable: false,
            }),
          ),
        ).toBeNull();
      }
    });

    it('retains unallocated equipment (nocrit / unassigned location) in its Java term', () => {
      expect(
        classifyMechMountedEquipmentTerm(
          makeMount({
            equipmentId: 'smartroboticcontrolsystem',
            category: EquipmentCategory.MISC_EQUIPMENT,
            weight: 1.5,
            location: undefined,
            slots: undefined,
          }),
        ),
      ).toBe('miscEquipment');
      expect(
        classifyMechMountedEquipmentTerm(
          makeMount({
            equipmentId: 'medium-laser',
            category: EquipmentCategory.ENERGY_WEAPON,
            weight: 1,
            location: undefined,
            slots: undefined,
          }),
        ),
      ).toBe('weapon');
      expect(
        classifyMechMountedEquipmentTerm(
          makeMount({
            equipmentId: 'ammo-ac-10',
            category: EquipmentCategory.AMMUNITION,
            weight: 1,
            location: undefined,
            slots: undefined,
          }),
        ),
      ).toBe('ammo');
    });
  });

  describe('installed mass from live editor selections', () => {
    it('projects all six TestMek equipment terms and preserves exact declared total conservation', () => {
      const equipment: IMountedEquipmentInstance[] = [
        // Managed non-removable components (must not be double-counted in payload)
        makeMount({
          instanceId: 'hs-1',
          equipmentId: 'double-heat-sink',
          category: EquipmentCategory.MISC_EQUIPMENT,
          weight: 1,
          isRemovable: false,
        }),
        makeMount({
          instanceId: 'jj-1',
          equipmentId: 'jump-jet-medium',
          category: EquipmentCategory.MOVEMENT,
          weight: 0.5,
          isRemovable: false,
        }),
        makeMount({
          instanceId: 'is-1',
          equipmentId: 'internal-structure-slot-endo-steel',
          category: EquipmentCategory.STRUCTURAL,
          weight: 0,
          isRemovable: false,
        }),
        makeMount({
          instanceId: 'arm-1',
          equipmentId: 'armor-slot-ferro-fibrous',
          category: EquipmentCategory.STRUCTURAL,
          weight: 0,
          isRemovable: false,
        }),
        // Fire weapon (1t) + Head turret carried -> also triggers ICE power amp & turret
        makeMount({
          instanceId: 'ml-1',
          equipmentId: 'medium-laser',
          name: 'Medium Laser',
          category: EquipmentCategory.ENERGY_WEAPON,
          weight: 1,
          location: MechLocation.HEAD,
          slots: [4],
        }),
        // C3 Master (5t, Electronics -> WeaponType)
        makeMount({
          instanceId: 'c3m-1',
          equipmentId: 'c3-master',
          category: EquipmentCategory.ELECTRONICS,
          weight: 5,
          location: MechLocation.RIGHT_TORSO,
          slots: [0, 1, 2, 3, 4],
        }),
        // B-Pod + M-Pod + RISC APDS (1t + 1t + 3t = 5t, Misc Equipment -> WeaponType)
        makeMount({
          instanceId: 'bpod-1',
          equipmentId: 'b-pod',
          category: EquipmentCategory.MISC_EQUIPMENT,
          weight: 1,
        }),
        makeMount({
          instanceId: 'mpod-1',
          equipmentId: 'm-pod',
          category: EquipmentCategory.MISC_EQUIPMENT,
          weight: 1,
        }),
        makeMount({
          instanceId: 'apds-1',
          equipmentId: 'risc-apds',
          category: EquipmentCategory.MISC_EQUIPMENT,
          weight: 3,
        }),
        // Physical weapon (Hatchet 3t -> MiscType)
        makeMount({
          instanceId: 'hatchet-1',
          equipmentId: 'hatchet',
          category: EquipmentCategory.PHYSICAL_WEAPON,
          weight: 3,
          location: MechLocation.RIGHT_ARM,
          slots: [4, 5, 6],
        }),
        // C3 Emergency Master (1.5t, Electronics -> MiscType)
        makeMount({
          instanceId: 'c3em-1',
          equipmentId: 'c3emergencymaster',
          category: EquipmentCategory.ELECTRONICS,
          weight: 1.5,
        }),
        // Unallocated nocrit SRCS (2.5t on 50t mech -> MiscType)
        makeMount({
          instanceId: 'srcs-1',
          equipmentId: 'smartroboticcontrolsystem',
          category: EquipmentCategory.MISC_EQUIPMENT,
          weight: 2.5,
          location: undefined,
          slots: undefined,
        }),
        // Standard ammo (1t) + legacy Coolant Pod (1t -> AmmoType)
        makeMount({
          instanceId: 'ammo-1',
          equipmentId: 'ammo-srm-2',
          category: EquipmentCategory.AMMUNITION,
          weight: 1,
        }),
        makeMount({
          instanceId: 'cp-1',
          equipmentId: 'coolant-pod',
          category: EquipmentCategory.MISC_EQUIPMENT,
          weight: 1,
        }),
      ];

      const selections: EditorWeightSelections = {
        engineType: EngineType.ICE,
        engineRating: 150,
        gyroType: GyroType.STANDARD,
        internalStructureType: InternalStructureType.STANDARD,
        cockpitType: CockpitType.STANDARD,
        heatSinkType: HeatSinkType.DOUBLE_IS,
        heatSinkCount: 10,
        jumpMP: 3, // 3 * 0.5t = 1.5t jump jets -> getWeightMiscEquip
        techBase: TechBase.INNER_SPHERE,
        equipment,
        bvContext: {
          source: {
            id: 'composite-test',
            chassis: 'Test',
            techBase: 'INNER_SPHERE',
            tonnage: 50,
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
          },
          types: {
            engineType: EngineType.ICE,
            gyroType: GyroType.STANDARD,
            cockpitType: CockpitType.STANDARD,
            internalStructureType: InternalStructureType.STANDARD,
            armorType: ArmorTypeEnum.STANDARD,
            heatSinkType: HeatSinkType.DOUBLE_IS,
          },
          equipment,
          sourceOnlySlots: [
            // Retained industrial ammo (1t -> getWeightAmmo)
            {
              location: MechLocation.LEFT_TORSO,
              slot: 8,
              text: 'ISFluidGun Ammo',
              kind: 'unclassified',
            },
            // Retained combat misc (0.5t A-Pod -> getWeightMiscEquip)
            {
              location: MechLocation.LEFT_LEG,
              slot: 4,
              text: 'ISAntiPersonnelPod',
              kind: 'unclassified',
            },
          ],
        },
      };

      const installedMass = measureMechInstalledMass(
        getEditorMechWeightBreakdown(
          50,
          selections,
          5,
          MechConfiguration.BIPED,
        ),
        equipment,
      );
      const projected = installedMass?.terms;
      if (!projected) throw new Error('Expected complete mounted terms');

      // Weapons: 1 (ML) + 5 (C3M) + 1 (B-Pod) + 1 (M-Pod) + 3 (RISC APDS) = 11
      // Ammo: 1 (SRM-2 ammo) + 1 (Coolant Pod) + 1 (retained ISFluidGun Ammo) = 3
      // MiscEquip: 1.5 (3 JJs) + 0.5 (HeadTurret) + 0.5 (A-Pod) + 3 (Hatchet) + 1.5 (C3EM) + 2.5 (SRCS) = 9.5
      // PowerAmp: ICE with 1t ML -> ceilToHalfTon(1/10) = 0.5
      // CarryingSpace: 0 (BattleMech has no InfantryCompartment or Bay)
      // ArmoredComponents: 1.0 (Cockpit) + 0.5 (ML slot) = 1.5
      expect(projected).toEqual({
        getWeightMiscEquip: 9.5,
        getWeightWeapon: 11,
        getWeightAmmo: 3,
        getWeightPowerAmp: 0.5,
        getWeightCarryingSpace: 0,
        getArmoredComponentWeight: 1.5,
      });

      // Exact conservation with existing real owners (no residual subtraction)
      const editor = getEditorMechWeight(
        50,
        selections,
        5,
        MechConfiguration.BIPED,
      );
      const payload = getEquipmentPayloadWeight(equipment);
      const payloadBreakdown = projectMechPayloadWeightTerms(equipment);
      expect(payloadBreakdown.total).toBe(payload);
      expect(installedMass).toMatchObject({
        mounted: 25.5,
        payload,
        exact: editor.weights.totalStructuralWeight + payload,
      });
      expect(
        projected.getWeightMiscEquip +
          projected.getWeightWeapon +
          projected.getWeightAmmo +
          projected.getWeightPowerAmp +
          projected.getWeightCarryingSpace +
          projected.getArmoredComponentWeight,
      ).toBe(
        editor.weights.jumpJetWeight +
          editor.weights.retainedEquipmentWeight +
          payload,
      );
    });

    it('returns exact zeros for an unarmed, unarmored-slot, fusion-engine BattleMech', () => {
      const selections: EditorWeightSelections = {
        engineType: EngineType.STANDARD,
        engineRating: 100,
        gyroType: GyroType.STANDARD,
        internalStructureType: InternalStructureType.STANDARD,
        cockpitType: CockpitType.STANDARD,
        heatSinkType: HeatSinkType.SINGLE,
        heatSinkCount: 10,
        jumpMP: 0,
        techBase: TechBase.INNER_SPHERE,
        equipment: [],
      };

      expect(getMechCarryingSpaceWeight()).toBe(0);
      expect(
        measureMechInstalledMass(
          getEditorMechWeightBreakdown(20, selections, 0),
          [],
        )?.terms,
      ).toEqual({
        getWeightMiscEquip: 0,
        getWeightWeapon: 0,
        getWeightAmmo: 0,
        getWeightPowerAmp: 0,
        getWeightCarryingSpace: 0,
        getArmoredComponentWeight: 0,
      });
    });
  });
});
