import { RangeBracket } from '@/types/gameplay';

export const ECM_RADIUS = 6;

/** Electronic Warfare equipment, which the Raven RVN-1X and RVN-3X mount. */
export const EW_EQUIPMENT_ECM_RADIUS = 3;

export const SQUAD_ANGEL_ECM_RADIUS = 2;

export const STEALTH_ARMOR_MODIFIERS: Readonly<Record<RangeBracket, number>> = {
  [RangeBracket.Short]: 0,
  [RangeBracket.Medium]: 1,
  [RangeBracket.Long]: 2,
  [RangeBracket.Extreme]: 2,
  [RangeBracket.OutOfRange]: 0,
};
