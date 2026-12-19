/**
 * Prepared hardpoint registry tests: verifies the committed registry loads all
 * prepared bodies with zero drops, maps Wasp `right-elbow` to RIGHT_FOREARM /
 * Right Arm and `left-shin` to LOWER, records Catapult arm pods without
 * forearms or hands, and exposes calibrated sectionCuts, seat roles,
 * emptyCovers and customSeats across all 3 approved bodies.
 * @spec openspec/changes/chassis-hardpoint-hierarchy-and-hotswap/specs/unit-sprite-system/spec.md
 * @spec openspec/changes/artist-model-hotswap-no-procedural-fallback/specs/unit-sprite-system/spec.md
 */
import { MechPartGroup } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation } from '@/types/construction/CriticalSlotAllocation';
import { BIPED_LOCATIONS } from '@/types/construction/mechConfigHelpers';

import { HardpointAnchorKind, HardpointFacing, SeatRole } from '../hardpoints';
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

  it('maps Wasp right-elbow to RIGHT_FOREARM and Right Arm with emptyCover, and left-shin to LOWER group', () => {
    const wasp = PREPARED_HARDPOINTS.table('wasp-wsp-1l');
    expect(wasp).toBeDefined();
    const elbow = wasp!.hardpoints.find((h) => h.id === 'right-elbow');
    expect(elbow).toBeDefined();
    expect(elbow!.section).toBe(SectionId.RIGHT_FOREARM);
    expect(elbow!.location).toBe(MechLocation.RIGHT_ARM);
    expect(elbow!.facing).toBe(HardpointFacing.FRONT);
    expect(elbow!.group).toBe(MechPartGroup.Upper);
    expect(elbow!.anchor.kind).toBe(HardpointAnchorKind.SEAT);
    expect(elbow!.emptyCover).toBeDefined();

    const shin = wasp!.hardpoints.find((h) => h.id === 'left-shin');
    expect(shin).toBeDefined();
    expect(shin!.section).toBe(SectionId.LEFT_SHIN);
    expect(shin!.location).toBe(MechLocation.LEFT_LEG);
    expect(shin!.group).toBe(MechPartGroup.Lower);
  });

  it('records Catapult without forearms or hands while keeping arm pods on upper arm with emptyCovers and clear-only CT housings', () => {
    const c1 = PREPARED_HARDPOINTS.table('catapult-cplt-c1');
    expect(c1).toBeDefined();
    expect(c1!.sections).not.toContain(SectionId.LEFT_FOREARM);
    expect(c1!.sections).not.toContain(SectionId.LEFT_HAND);
    expect(c1!.sections).not.toContain(SectionId.RIGHT_FOREARM);
    expect(c1!.sections).not.toContain(SectionId.RIGHT_HAND);
    const leftPod = c1!.hardpoints.find((h) => h.id === 'left-pod');
    expect(leftPod?.section).toBe(SectionId.LEFT_UPPER_ARM);
    expect(leftPod?.location).toBe(MechLocation.LEFT_ARM);
    expect(leftPod?.emptyCover).toBeDefined();
    const housings = c1!.hardpoints.find(
      (h) => h.id === 'center-torso-housings',
    );
    expect(housings?.role).toBe(SeatRole.CLEAR_ONLY);
  });

  it('marks Panther right-forearm-turned as ALTERNATE and covers all 8 biped locations with primary seats and calibrated sectionCuts on all 3 approved bodies', () => {
    const panther = PREPARED_HARDPOINTS.table('panther-alley-cat-1')!;
    expect(
      panther.hardpoints.find((h) => h.id === 'right-forearm-turned')?.role,
    ).toBe(SeatRole.ALTERNATE);

    for (const id of [
      'panther-alley-cat-1',
      'wasp-wsp-1l',
      'catapult-cplt-c1',
    ]) {
      const table = PREPARED_HARDPOINTS.table(id)!;
      expect(table.sectionCuts?.length ?? 0).toBeGreaterThanOrEqual(11);
      const primaryLocations = new Set(
        table.hardpoints
          .filter((h) => (h.role ?? SeatRole.PRIMARY) === SeatRole.PRIMARY)
          .map((h) => h.location),
      );
      for (const loc of BIPED_LOCATIONS) {
        expect(primaryLocations.has(loc)).toBe(true);
      }
    }
  });
});
