/** What an attack roll of 2 does to a RISC laser pulse module. */
import type { CombatLocation, IGameSession } from '@/types/gameplay';
import type { WeaponFireMode } from '@/types/gameplay/IndirectFireInterfaces';

import { GamePhase } from '@/types/gameplay';

import type { D6Roller } from './diceTypes';

import { resolveCriticalHits } from './criticalHitResolution';
import { appendCritInducedAmmoExplosionEvents } from './gameSessionAttackResolution.ammoExplosions';
import { emitCriticalEvents } from './gameSessionAttackResolutionHelpers';
import { workingRiscPulseModule } from './riscPulseModule';

/**
 * PulseLaserWeaponHandler.java:72-79: a laser in Pulse mode whose attack roll
 * is a 2 sets its module off. The blast is the one a critical hit on the module
 * causes, so it is resolved as that critical hit.
 */
export function explodeRiscPulseModuleOnTwo(
  session: IGameSession,
  shot: {
    readonly unitId: string;
    readonly weaponId: string;
    readonly mode: WeaponFireMode | undefined;
    readonly attackRoll: number;
  },
  d6Roller: D6Roller,
): IGameSession {
  const unit = session.currentState.units[shot.unitId];
  if (shot.attackRoll !== 2 || shot.mode !== 'Pulse') return session;
  const pulseModule = workingRiscPulseModule(unit, shot.weaponId);
  if (!unit.componentDamage || !pulseModule) return session;
  const { events } = resolveCriticalHits(
    shot.unitId,
    pulseModule.location as CombatLocation,
    {
      ...unit.criticalSlotManifest,
      [pulseModule.location]: [pulseModule.entry],
    },
    unit.componentDamage,
    () => 1,
    1,
  );
  return appendCritInducedAmmoExplosionEvents({
    session: emitCriticalEvents(
      session,
      events,
      session.currentState.turn,
      shot.unitId,
      { phase: GamePhase.WeaponAttack },
    ),
    criticalEvents: events,
    targetId: shot.unitId,
    d6Roller,
    phase: GamePhase.WeaponAttack,
  });
}
