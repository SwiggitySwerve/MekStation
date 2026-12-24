import { type IGameState } from '@/types/gameplay';
import { markCriticalSlotManifestEntryDestroyed } from '@/utils/gameplay/criticalHitResolution/manifest';
import { chargedPpcLossEvent } from '@/utils/gameplay/equipmentSwitch';

import type { IDeclaredWeaponShot } from './weaponAttackShots';

import { applyNativeRunnerEvents } from '../SimulationRunner.nativeUnits';

/** A charged PPC is destroyed on an attack roll of 2, on the unit and on the manifest kept beside it. */
export function loseChargedPpc(
  state: IGameState,
  shot: IDeclaredWeaponShot,
  attackRoll: number,
): IGameState {
  const { attackerId, events, gameId, manifestsByUnit, weaponId } = shot;
  const event = chargedPpcLossEvent(
    { id: gameId, currentState: state, events },
    attackerId,
    weaponId,
    attackRoll,
  );
  if (!event) return state;
  const lost = event.payload as { location: string; slotIndex: number };
  const manifest = markCriticalSlotManifestEntryDestroyed(
    manifestsByUnit?.get(attackerId),
    { ...lost, destroyed: true },
    lost.location,
  );
  if (manifest) manifestsByUnit?.set(attackerId, manifest);
  return applyNativeRunnerEvents(state, events, [event]);
}
