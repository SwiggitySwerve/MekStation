import { MechLocation } from '@/types/construction';
import { UnitValidationSeverity } from '@/types/validation/UnitValidationInterfaces';
import {
  issuesFor,
  mounted,
} from '@/utils/construction/slotOperations/__tests__/placement.test-helpers';

import { getSlotPlacementSummary } from '../placement';

describe('getSlotPlacementSummary', () => {
  it('reports nothing for an empty loadout', () => {
    expect(getSlotPlacementSummary([])).toEqual({
      placedSlots: 0,
      pendingSlots: 0,
      unplacedItems: 0,
    });
  });

  it('splits slots into placed and pending by complete slot assignment', () => {
    const placed = mounted('large-laser', 2, {
      location: MechLocation.RIGHT_ARM,
      slots: [4, 5],
    });
    const unplaced = mounted('ppc', 3);
    expect(getSlotPlacementSummary([placed, unplaced])).toEqual({
      placedSlots: 2,
      pendingSlots: 3,
      unplacedItems: 1,
    });
  });

  it('treats a located item with an incomplete slot list as pending', () => {
    const partial = mounted('ppc', 3, {
      location: MechLocation.LEFT_ARM,
      slots: [4],
    });
    expect(getSlotPlacementSummary([partial])).toEqual({
      placedSlots: 0,
      pendingSlots: 3,
      unplacedItems: 1,
    });
  });

  it('counts a located slotless item as placed', () => {
    const slotless = mounted('targeting-computer-link', 0, {
      location: MechLocation.CENTER_TORSO,
      slots: [],
    });
    expect(getSlotPlacementSummary([slotless])).toEqual({
      placedSlots: 0,
      pendingSlots: 0,
      unplacedItems: 0,
    });
  });
});

describe('getEquipmentSlotIssues placement legality', () => {
  // MegaMek 48fcb2f64 TestMek.java:495-502.
  it('requires no location for a mount with zero critical slots', () => {
    const control = mounted('smartroboticcontrolsystem', 0);
    expect(issuesFor(control)).toEqual([]);
    expect(getSlotPlacementSummary([control]).unplacedItems).toBe(0);
  });

  it('reports equipment requiring slots without a location as an error', () => {
    expect(issuesFor(mounted('PPC', 3))).toEqual([
      expect.objectContaining({
        instanceId: 'PPC',
        message: 'PPC needs a location.',
        severity: UnitValidationSeverity.ERROR,
      }),
    ]);
  });

  it.each([{ slots: [] }, { slots: [4] }])(
    'reports an incomplete assignment $slots as an error',
    ({ slots }) => {
      const issues = issuesFor(
        mounted('PPC', 3, { location: MechLocation.RIGHT_ARM, slots }),
      );
      expect(issues).toEqual([
        expect.objectContaining({
          message: 'PPC in Right Arm needs 3 distinct critical slots.',
          severity: UnitValidationSeverity.ERROR,
        }),
      ]);
    },
  );

  it('clears the placement error once all critical slots are assigned', () => {
    expect(
      issuesFor(
        mounted('PPC', 3, {
          location: MechLocation.RIGHT_ARM,
          slots: [4, 5, 6],
        }),
      ),
    ).toEqual([]);
  });
});
