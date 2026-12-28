import { MechLocation } from '@/types/construction';

/** The Atlas AS7-D allocation the concept was drawn with. */
export const atlasArmorData = [
  { location: MechLocation.HEAD, current: 9, maximum: 9 },
  {
    location: MechLocation.CENTER_TORSO,
    current: 47,
    maximum: 62,
    rear: 14,
    rearMaximum: 15,
  },
  {
    location: MechLocation.LEFT_TORSO,
    current: 32,
    maximum: 42,
    rear: 10,
    rearMaximum: 10,
  },
  {
    location: MechLocation.RIGHT_TORSO,
    current: 32,
    maximum: 42,
    rear: 10,
    rearMaximum: 10,
  },
  { location: MechLocation.LEFT_ARM, current: 34, maximum: 34 },
  { location: MechLocation.RIGHT_ARM, current: 34, maximum: 34 },
  { location: MechLocation.LEFT_LEG, current: 41, maximum: 42 },
  { location: MechLocation.RIGHT_LEG, current: 41, maximum: 42 },
];
