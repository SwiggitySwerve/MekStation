/** @spec openspec/specs/game-session-management/spec.md */
import type { IComponentDamageState } from '@/types/gameplay';

export function buildDefaultComponentDamageState(): IComponentDamageState {
  return {
    engineHits: 0,
    gyroHits: 0,
    sensorHits: 0,
    lifeSupport: 0,
    cockpitHit: false,
    actuators: {},
    weaponsDestroyed: [],
    heatSinksDestroyed: 0,
    jumpJetsDestroyed: 0,
    superCooledMyomerHits: 0,
    emergencyCoolantSystemDamaged: false,
    playtestAutocannonFirstCrits: [],
    breachedLocations: [],
  } as const;
}

export const DEFAULT_COMPONENT_DAMAGE: IComponentDamageState =
  buildDefaultComponentDamageState();
