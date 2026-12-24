/** A gun of the simulator that blows up on an attack roll of 2. */
import type { IGameEvent, IGameState } from '@/types/gameplay';
import type { CriticalSlotManifest } from '@/utils/gameplay/criticalHitResolution/types';

import { GamePhase } from '@/types/gameplay';
import { criticalsOnTwo } from '@/utils/gameplay/attackRollExplosion';
import { buildDefaultComponentDamageState } from '@/utils/gameplay/gameSessionAttackResolutionHelpers';
import { entryAt } from '@/utils/indexed';

import type { IWeapon } from '../../ai/types';

import { appendUnitDestroyedEvent } from './utils';
import { applyCritAmmoExplosions } from './weaponAttackAmmoExplosions';
import { emitCritEvents } from './weaponAttackHelpers';
import {
  applyEquipmentCriticalEventsToState,
  persistDamageManifest,
} from './weaponAttackHitResolutionState';

/**
 * The state after the shooter's gun has blown up, unchanged when the gun has
 * no whole slot left (HVACWeaponHandler.java:102-125). The caller has spent the
 * shot's round, so the last one leaves nothing to explode
 * (EquipmentType.java:494-501). The simulator never declares a RISC pulse
 * module's Pulse mode, so only the autocannon reaches this.
 */
export function explodeShooterOnTwo(options: {
  readonly state: IGameState;
  readonly unitId: string;
  readonly weapon: IWeapon;
  readonly attackRoll: number;
  readonly manifest: CriticalSlotManifest;
  readonly events: IGameEvent[];
  readonly gameId: string;
  readonly d6Roller: () => number;
  readonly weaponsByUnit?: ReadonlyMap<string, readonly IWeapon[]>;
  readonly manifestsByUnit?: Map<string, CriticalSlotManifest>;
  readonly optionalRules?: readonly string[];
}): IGameState {
  const { attackRoll, events, gameId, unitId, weapon } = options;
  const unit = entryAt(options.state.units, unitId);
  const componentDamage =
    unit.componentDamage ?? buildDefaultComponentDamageState();
  const blast = criticalsOnTwo(
    { ...unit, componentDamage, criticalSlotManifest: options.manifest },
    {
      unitId,
      weaponId: weapon.id,
      weaponName: weapon.name,
      mode: undefined,
      attackRoll,
    },
  );
  if (!blast) return options.state;

  persistDamageManifest({
    manifestsByUnit: options.manifestsByUnit,
    targetId: unitId,
    manifest: blast.updatedManifest,
  });
  const emitted = emitCritEvents({
    events,
    gameId,
    turn: options.state.turn,
    attackerId: unitId,
    targetId: unitId,
    critEvents: blast.events,
    targetAlreadyDestroyed: unit.destroyed,
    targetPilotingSkill: unit.piloting,
  });
  const marked = applyEquipmentCriticalEventsToState(
    {
      ...options.state,
      units: {
        ...options.state.units,
        [unitId]: { ...unit, componentDamage: blast.updatedComponentDamage },
      },
    },
    unitId,
    blast.events,
  );
  const exploded = applyCritAmmoExplosions({
    currentState: marked,
    events,
    gameId,
    unitId,
    targetId: unitId,
    damageResult: { criticalEvents: blast.events },
    d6Roller: options.d6Roller,
    weaponsByUnit: options.weaponsByUnit,
    manifestsByUnit: options.manifestsByUnit,
    optionalRules: options.optionalRules,
    critUnitDestroyed: emitted.unitDestroyed,
    critDestructionCause: emitted.destructionCause,
  });
  if (exploded.critUnitDestroyed && !unit.destroyed) {
    appendUnitDestroyedEvent({
      events,
      gameId,
      turn: exploded.currentState.turn,
      phase: GamePhase.WeaponAttack,
      unitId,
      cause: exploded.critDestructionCause ?? 'ammo_explosion',
    });
  }
  return exploded.currentState;
}
