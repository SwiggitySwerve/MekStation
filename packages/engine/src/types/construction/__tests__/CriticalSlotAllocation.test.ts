import { LOCATION_SLOT_COUNTS } from '../CriticalSlotAllocation';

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
