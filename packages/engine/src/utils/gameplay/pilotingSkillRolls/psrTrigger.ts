/** Which trigger a piloting roll came from, and whether terrain forced it. */
import type { IPendingPSR } from '@/types/gameplay';

import { PSRTrigger } from './types';

const TERRAIN_PSR_TRIGGERS = new Set<PSRTrigger>([
  PSRTrigger.EnteringRubble,
  PSRTrigger.RunningRoughTerrain,
  PSRTrigger.MovingOnIce,
  PSRTrigger.LandingOnIce,
  PSRTrigger.EnteringWater,
  PSRTrigger.ExitingWater,
  PSRTrigger.Skidding,
  PSRTrigger.SwampBogDown,
  PSRTrigger.BuildingCollapse,
  PSRTrigger.BackwardLevelChange,
  PSRTrigger.EnteringBuilding,
]);

type TriggeredPSR = Pick<IPendingPSR, 'reasonCode' | 'triggerSource'>;

export function getPSRTrigger(psr: TriggeredPSR): PSRTrigger {
  return (psr.reasonCode ?? psr.triggerSource) as PSRTrigger;
}

export function isTerrainPSR(psr: TriggeredPSR): boolean {
  return TERRAIN_PSR_TRIGGERS.has(getPSRTrigger(psr));
}
