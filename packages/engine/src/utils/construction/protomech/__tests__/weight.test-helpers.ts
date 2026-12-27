import { ProtoMechLocation as L } from '@/types/construction/UnitLocation';

/** A bare 5-ton ProtoMech with three points of head armor. */
export const base = {
  weightPerUnit: 5,
  engineRating: 0,
  armorType: 42,
  hasMainGun: false,
  armorByLocation: {
    [L.HEAD]: 3,
    [L.TORSO]: 0,
    [L.LEFT_ARM]: 0,
    [L.RIGHT_ARM]: 0,
    [L.LEGS]: 0,
    [L.MAIN_GUN]: 0,
  },
  equipment: [],
};
