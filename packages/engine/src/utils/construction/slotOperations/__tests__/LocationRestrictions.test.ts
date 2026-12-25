/**
 * Location Restrictions Tests
 *
 * Tests for equipment placement location restrictions.
 * Ensures equipment can only be placed in valid locations.
 */

import { MechLocation } from '@/types/construction';
import { EngineType } from '@/types/construction/EngineType';
import { GyroType } from '@/types/construction/GyroType';
import { TechBase } from '@/types/enums';
import { EquipmentCategory } from '@/types/equipment';
import { isValidLocationForEquipment } from '@/types/equipment/EquipmentPlacement';
import { MechConfiguration } from '@/types/unit/BattleMechInterfaces';
import { getEquipmentSlotIssues } from '@/utils/construction/slotOperations/placement';

describe('Location Restrictions', () => {
  // ===========================================================================
  // isValidLocationForEquipment
  // ===========================================================================
  describe('isValidLocationForEquipment', () => {
    describe('unrestricted equipment', () => {
      it('should allow placement in any location for unrestricted equipment', () => {
        const unrestricted = 'medium-laser'; // No specific placement rules

        const allLocations = [
          MechLocation.HEAD,
          MechLocation.CENTER_TORSO,
          MechLocation.LEFT_TORSO,
          MechLocation.RIGHT_TORSO,
          MechLocation.LEFT_ARM,
          MechLocation.RIGHT_ARM,
          MechLocation.LEFT_LEG,
          MechLocation.RIGHT_LEG,
        ];

        allLocations.forEach((location) => {
          expect(isValidLocationForEquipment(unrestricted, location)).toBe(
            true,
          );
        });
      });
    });

    describe('jump jet restrictions', () => {
      // These are the actual equipment IDs from PLACEMENT_RULES
      const jumpJetIds = [
        'jump-jet-light',
        'jump-jet-medium',
        'jump-jet-heavy',
        'improved-jump-jet-light',
        'improved-jump-jet-medium',
        'improved-jump-jet-heavy',
      ];

      it('should allow jump jets in torsos', () => {
        const torsoLocations = [
          MechLocation.CENTER_TORSO,
          MechLocation.LEFT_TORSO,
          MechLocation.RIGHT_TORSO,
        ];

        jumpJetIds.forEach((jetId) => {
          torsoLocations.forEach((location) => {
            expect(isValidLocationForEquipment(jetId, location)).toBe(true);
          });
        });
      });

      it('should allow jump jets in legs', () => {
        const legLocations = [MechLocation.LEFT_LEG, MechLocation.RIGHT_LEG];

        jumpJetIds.forEach((jetId) => {
          legLocations.forEach((location) => {
            expect(isValidLocationForEquipment(jetId, location)).toBe(true);
          });
        });
      });

      it('should NOT allow jump jets in arms', () => {
        const armLocations = [MechLocation.LEFT_ARM, MechLocation.RIGHT_ARM];

        jumpJetIds.forEach((jetId) => {
          armLocations.forEach((location) => {
            expect(isValidLocationForEquipment(jetId, location)).toBe(false);
          });
        });
      });

      it('should NOT allow jump jets in head', () => {
        jumpJetIds.forEach((jetId) => {
          expect(isValidLocationForEquipment(jetId, MechLocation.HEAD)).toBe(
            false,
          );
        });
      });
    });
  });
});

// Pinned MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587, TestMek.isValidMekLocation
// (TestMek.java:1658-1810): IS CASE must be in a torso location, centre torso
// included (`mek.locationIsTorso`, :1752-1760); no rule restricts Guardian ECM.
describe('pinned Java mek locations', () => {
  const BIPED = [
    MechLocation.HEAD,
    MechLocation.CENTER_TORSO,
    MechLocation.LEFT_TORSO,
    MechLocation.RIGHT_TORSO,
    MechLocation.LEFT_ARM,
    MechLocation.RIGHT_ARM,
    MechLocation.LEFT_LEG,
    MechLocation.RIGHT_LEG,
  ];
  const TORSOS = [
    MechLocation.CENTER_TORSO,
    MechLocation.LEFT_TORSO,
    MechLocation.RIGHT_TORSO,
  ];

  // IS CASE and CASE-P share one clause (TestMek.java:1752-1753, IS_CASE / IS_CASE_P).
  it.each(
    ['case', 'case-p-prototype'].flatMap((id) =>
      BIPED.map((location) => [id, location] as const),
    ),
  )('%s in %s is valid only in a torso', (id, location) => {
    expect(isValidLocationForEquipment(id, location)).toBe(
      TORSOS.includes(location),
    );
  });

  // CASE II (IS and Clan) and Clan CASE have no Java location rule; canonical
  // units carry CASE II in their arms. `clan-case` has no catalog identity yet.
  it.each(
    ['caseii', 'clan-caseii', 'clan-case'].flatMap((id) =>
      BIPED.map((location) => [id, location] as const),
    ),
  )('%s may be mounted in %s', (id, location) => {
    expect(isValidLocationForEquipment(id, location)).toBe(true);
  });

  it('does not allow IS CASE in a tripod centre leg', () => {
    expect(isValidLocationForEquipment('case', MechLocation.CENTER_LEG)).toBe(
      false,
    );
  });

  it.each(BIPED)('Guardian ECM may be mounted in %s', (location) => {
    expect(isValidLocationForEquipment('guardian-ecm', location)).toBe(true);
  });

  const mount = (
    equipmentId: string,
    name: string,
    location: MechLocation,
    slots: number[],
  ) => ({
    instanceId: `${equipmentId}@${location}`,
    equipmentId,
    name,
    category: EquipmentCategory.MISC_EQUIPMENT,
    weight: 1,
    criticalSlots: slots.length,
    heat: 0,
    techBase: TechBase.INNER_SPHERE,
    location,
    slots,
    isRearMounted: false,
    linkedAmmoId: undefined,
    isRemovable: true,
    isOmniPodMounted: false,
  });
  const placementIssues = (equipment: ReturnType<typeof mount>[]) =>
    getEquipmentSlotIssues(
      equipment,
      MechConfiguration.BIPED,
      EngineType.STANDARD,
      250,
      GyroType.STANDARD,
    ).filter((issue) => issue.message.includes('cannot be placed'));

  it('raises no placement issue for CASE in the centre torso or ECM in an arm', () => {
    expect(
      placementIssues([
        mount('case', 'CASE', MechLocation.CENTER_TORSO, [10]),
        mount(
          'guardian-ecm',
          'Guardian ECM Suite',
          MechLocation.LEFT_ARM,
          [4, 5],
        ),
      ]),
    ).toEqual([]);
  });

  it('still rejects IS CASE in an arm', () => {
    expect(
      placementIssues([mount('case', 'CASE', MechLocation.LEFT_ARM, [4])]).map(
        (issue) => issue.message,
      ),
    ).toEqual(['CASE cannot be placed in Left Arm.']);
  });
});
