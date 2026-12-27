import type { IComponentDamageState } from '@/types/gameplay';

import { buildDefaultComponentDamageState } from '@/utils/gameplay/componentDamage';

// The most turns any battle may run.
export const MAX_TURNS = 100;
export const DEFAULT_TONNAGE = 65;
export const DEFAULT_PILOTING = 5;
export const DEFAULT_GUNNERY = 4;
export const MEDIUM_LASER_HEAT = 3;
export const MEDIUM_LASER_DAMAGE = 5;
export const MEDIUM_LASER_SHORT_RANGE = 3;
export const MEDIUM_LASER_MEDIUM_RANGE = 6;
export const MEDIUM_LASER_LONG_RANGE = 9;

export const DEFAULT_COMPONENT_DAMAGE: IComponentDamageState =
  buildDefaultComponentDamageState();
