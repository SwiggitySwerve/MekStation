import {
  DISTRIBUTED_ALLOCATION_RULES,
  LOCATION_SLOT_COUNTS,
  MechLocation,
} from '../CriticalSlotAllocation';

function getDistributedRule(componentType: string) {
  const rule = DISTRIBUTED_ALLOCATION_RULES.find(
    (candidate) => candidate.componentType === componentType,
  );

  if (!rule) {
    throw new Error(`Missing distributed allocation rule: ${componentType}`);
  }

  return rule;
}

describe('distributed critical-slot allocation rules', () => {
  it('preserves preferred placement order for Inner Sphere endo steel', () => {
    expect(getDistributedRule('Endo Steel (IS)').preferredLocations).toEqual([
      MechLocation.LEFT_TORSO,
      MechLocation.RIGHT_TORSO,
      MechLocation.LEFT_ARM,
      MechLocation.RIGHT_ARM,
      MechLocation.LEFT_LEG,
      MechLocation.RIGHT_LEG,
    ]);
  });

  it('does not share mutable preferred-location arrays between rules', () => {
    expect(getDistributedRule('Endo Steel (IS)').preferredLocations).not.toBe(
      getDistributedRule('Ferro-Fibrous (IS)').preferredLocations,
    );
  });
});

describe('LOCATION_SLOT_COUNTS', () => {
  // The keys are the location names saved in unit files, so they are spelled out.
  it('gives 6 head and leg slots, 12 torso and arm slots, none to fighter locations', () => {
    expect(LOCATION_SLOT_COUNTS).toEqual({
      Head: 6,
      'Center Torso': 12,
      'Left Torso': 12,
      'Right Torso': 12,
      'Left Arm': 12,
      'Right Arm': 12,
      'Left Leg': 6,
      'Right Leg': 6,
      'Center Leg': 6,
      'Front Left Leg': 6,
      'Front Right Leg': 6,
      'Rear Left Leg': 6,
      'Rear Right Leg': 6,
      Nose: 0,
      'Left Wing': 0,
      'Right Wing': 0,
      Aft: 0,
      Fuselage: 0,
    });
  });
});
