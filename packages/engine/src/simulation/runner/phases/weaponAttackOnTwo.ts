/** What an attack roll of 2 costs the unit that fired. */
import { type IGameState } from '@/types/gameplay';
import { attackRollBlast } from '@/utils/gameplay/attackRollExplosion';
import { markCriticalSlotManifestEntryDestroyed } from '@/utils/gameplay/criticalHitResolution/manifest';
import { chargedPpcLossEvent } from '@/utils/gameplay/equipmentSwitch';
import { applyEvent } from '@/utils/gameplay/gameState';
import { entryAt } from '@/utils/indexed';

import type { IDeclaredWeaponShot } from './weaponAttackShots';

import { applyNativeRunnerEvents } from '../SimulationRunner.nativeUnits';
import { applyCritAmmoExplosions } from './weaponAttackAmmoExplosions';
import { emitCritEvents } from './weaponAttackCriticalEvents';

/** A charged PPC is destroyed, on the unit and on the manifest kept beside it. */
function loseChargedPpc(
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

/**
 * A charged PPC, a RISC pulse module or a Hyper-Velocity autocannon on an
 * attack roll of 2. `gunBlewUp` says the weapon fired nothing; a pulse module's
 * laser still fires.
 */
export function resolveAttackRollOfTwo(
  state: IGameState,
  shot: IDeclaredWeaponShot,
  attackRoll: number,
): { readonly state: IGameState; readonly gunBlewUp: boolean } {
  const { attackerId, baseWeapon, events, gameId, manifestsByUnit } = shot;
  const intact = loseChargedPpc(state, shot, attackRoll);
  const unit = entryAt(intact.units, attackerId);
  const mode = shot.selectedMode?.id === 'Pulse' ? 'Pulse' : undefined;
  const blast = attackRollBlast(
    {
      ...unit,
      criticalSlotManifest:
        manifestsByUnit?.get(attackerId) ?? unit.criticalSlotManifest,
    },
    {
      unitId: attackerId,
      weaponId: shot.weaponId,
      weaponName: baseWeapon.name,
      mode,
      attackRoll,
    },
  );
  if (!blast) return { state: intact, gunBlewUp: false };
  manifestsByUnit?.set(attackerId, blast.updatedManifest);
  const first = events.length;
  emitCritEvents({
    events,
    gameId,
    turn: intact.turn,
    attackerId,
    targetId: attackerId,
    critEvents: blast.events,
    targetAlreadyDestroyed: unit.destroyed,
    targetPilotingSkill: unit.piloting,
  });
  const { currentState } = applyCritAmmoExplosions({
    currentState: events.slice(first).reduce(applyEvent, intact),
    events,
    gameId,
    targetId: attackerId,
    unitId: attackerId,
    d6Roller: shot.d6Roller,
    weaponsByUnit: shot.weaponsByUnit,
    manifestsByUnit,
    optionalRules: shot.optionalRules,
    damageResult: { criticalEvents: blast.events },
    critUnitDestroyed: false,
    critDestructionCause: undefined,
  });
  return { state: currentState, gunBlewUp: mode === undefined };
}
