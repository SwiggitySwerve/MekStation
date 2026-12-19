/**
 * Prepared hardpoint registry tests: verifies the committed registry loads all
 * prepared bodies with zero drops, maps Wasp `right-elbow` to RIGHT_FOREARM /
 * Right Arm and `left-shin` to LOWER, and records Catapult arm pods without
 * forearms or hands.
 * @spec openspec/changes/chassis-hardpoint-hierarchy-and-hotswap/specs/unit-sprite-system/spec.md
 */
import { MechPartGroup } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation } from '@/types/construction/CriticalSlotAllocation';

import { HardpointAnchorKind, HardpointFacing } from '../hardpoints';
import { PREPARED_HARDPOINTS } from '../preparedHardpointRegistry';
import { SectionId } from '../sectionHierarchy';

describe('PREPARED_HARDPOINTS registry', () => {
  it('loads every prepared body and drops nothing', () => {
    expect(PREPARED_HARDPOINTS.dropped).toEqual([]);
    expect(PREPARED_HARDPOINTS.chassisIds).toEqual([
      'panther-alley-cat-1',
      'wasp-wsp-1l',
      'catapult-cplt-c1',
      'catapult-cplt-c3',
      'catapult-cplt-k3',
    ]);
  });

  it('maps Wasp right-elbow to RIGHT_FOREARM and Right Arm, and left-shin to LOWER group', () => {
    const wasp = PREPARED_HARDPOINTS.table('wasp-wsp-1l');
    expect(wasp).toBeDefined();
    const elbow = wasp!.hardpoints.find((h) => h.id === 'right-elbow');
    expect(elbow).toBeDefined();
    expect(elbow!.section).toBe(SectionId.RIGHT_FOREARM);
    expect(elbow!.location).toBe(MechLocation.RIGHT_ARM);
    expect(elbow!.facing).toBe(HardpointFacing.FRONT);
    expect(elbow!.group).toBe(MechPartGroup.Upper);
    expect(elbow!.anchor.kind).toBe(HardpointAnchorKind.SEAT);

    const shin = wasp!.hardpoints.find((h) => h.id === 'left-shin');
    expect(shin).toBeDefined();
    expect(shin!.section).toBe(SectionId.LEFT_SHIN);
    expect(shin!.location).toBe(MechLocation.LEFT_LEG);
    expect(shin!.group).toBe(MechPartGroup.Lower);
  });

  it('records Catapult without forearms or hands while keeping arm pods on upper arm', () => {
    const c1 = PREPARED_HARDPOINTS.table('catapult-cplt-c1');
    expect(c1).toBeDefined();
    expect(c1!.sections).not.toContain(SectionId.LEFT_FOREARM);
    expect(c1!.sections).not.toContain(SectionId.LEFT_HAND);
    expect(c1!.sections).not.toContain(SectionId.RIGHT_FOREARM);
    expect(c1!.sections).not.toContain(SectionId.RIGHT_HAND);
    const leftPod = c1!.hardpoints.find((h) => h.id === 'left-pod');
    expect(leftPod?.section).toBe(SectionId.LEFT_UPPER_ARM);
    expect(leftPod?.location).toBe(MechLocation.LEFT_ARM);
  });
});
