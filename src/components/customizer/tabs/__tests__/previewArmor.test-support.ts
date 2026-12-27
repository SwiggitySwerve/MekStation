import { MechLocation } from '@/types/construction/CriticalSlotAllocation';

/** Input armor for the preview builders: every location of every body plan. */
export const previewArmorAllocation = () => ({
  [MechLocation.HEAD]: 9,
  [MechLocation.CENTER_TORSO]: 20,
  centerTorsoRear: 6,
  [MechLocation.LEFT_TORSO]: 15,
  leftTorsoRear: 5,
  [MechLocation.RIGHT_TORSO]: 15,
  rightTorsoRear: 5,
  [MechLocation.LEFT_ARM]: 10,
  [MechLocation.RIGHT_ARM]: 10,
  [MechLocation.LEFT_LEG]: 14,
  [MechLocation.RIGHT_LEG]: 14,
  [MechLocation.FRONT_LEFT_LEG]: 11,
  [MechLocation.FRONT_RIGHT_LEG]: 12,
  [MechLocation.REAR_LEFT_LEG]: 13,
  [MechLocation.REAR_RIGHT_LEG]: 14,
  [MechLocation.CENTER_LEG]: 15,
});
