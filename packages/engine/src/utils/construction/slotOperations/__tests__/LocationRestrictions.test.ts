/**
 * Location Restrictions Tests
 *
 * Tests for equipment placement location restrictions.
 * Ensures equipment can only be placed in valid locations.
 */

import { MechLocation } from '@/types/construction';
import { EngineType } from '@/types/construction/EngineType';
import { GyroType } from '@/types/construction/GyroType';
import { EquipmentCategory } from '@/types/equipment';
import { isValidLocationForEquipment } from '@/types/equipment/EquipmentPlacement';
import { MechConfiguration } from '@/types/unit/BattleMechInterfaces';
import { getEquipmentSlotIssues } from '@/utils/construction/slotOperations/placement';

import { mounted } from './placement.test-helpers';

// The eight biped locations.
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

describe('Location Restrictions', () => {
  // ===========================================================================
  // isValidLocationForEquipment
  // ===========================================================================
  describe('isValidLocationForEquipment', () => {
    describe('unrestricted equipment', () => {
      it('should allow placement in any location for unrestricted equipment', () => {
        const unrestricted = 'medium-laser'; // No specific placement rules

        BIPED.forEach((location) => {
          expect(isValidLocationForEquipment(unrestricted, location)).toBe(
            true,
          );
        });
      });
    });

    describe('jump jet restrictions', () => {
      // These are the actual restricted equipment IDs
      const jumpJetIds = [
        'jump-jet-light',
        'jump-jet-medium',
        'jump-jet-heavy',
        'improved-jump-jet-light',
        'improved-jump-jet-medium',
        'improved-jump-jet-heavy',
      ];
      const jumpJetLocations: MechLocation[] = [
        MechLocation.CENTER_TORSO,
        MechLocation.LEFT_TORSO,
        MechLocation.RIGHT_TORSO,
        MechLocation.LEFT_LEG,
        MechLocation.RIGHT_LEG,
      ];

      it.each(
        jumpJetIds.flatMap((id) =>
          BIPED.map(
            (location) =>
              [id, location, jumpJetLocations.includes(location)] as const,
          ),
        ),
      )('%s in %s is allowed: %s', (jetId, location, allowed) => {
        expect(isValidLocationForEquipment(jetId, location)).toBe(allowed);
      });

      // TestMek.java:1768-1769, `mek.locationIsLeg`: quad and tripod legs too.
      it.each([
        MechLocation.CENTER_LEG,
        MechLocation.FRONT_LEFT_LEG,
        MechLocation.FRONT_RIGHT_LEG,
        MechLocation.REAR_LEFT_LEG,
        MechLocation.REAR_RIGHT_LEG,
      ])('a jump jet may be mounted in %s', (location) => {
        expect(isValidLocationForEquipment('jump-jet-medium', location)).toBe(
          true,
        );
      });
    });
  });
});

// Pinned MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587, TestMek.isValidMekLocation
// (TestMek.java:1658-1810): IS CASE must be in a torso location, centre torso
// included (`mek.locationIsTorso`, :1752-1760); no rule restricts Guardian ECM.
describe('pinned Java mek locations', () => {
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
    ...mounted(`${equipmentId}@${location}`, slots.length, { location, slots }),
    equipmentId,
    name,
    category: EquipmentCategory.MISC_EQUIPMENT,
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
