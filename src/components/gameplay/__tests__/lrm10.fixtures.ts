import type { IWeapon } from '@/simulation/ai/types';

export const lrm10: IWeapon = {
  id: 'lrm10-1',
  name: 'LRM-10',
  shortRange: 7,
  mediumRange: 14,
  longRange: 21,
  damage: 10,
  heat: 4,
  minRange: 6,
  ammoPerTon: 12,
  destroyed: false,
};
