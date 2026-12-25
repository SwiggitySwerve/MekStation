import {
  GameEventType,
  type GamePhase,
  type IGameEvent,
  type IGameState,
} from '@/types/gameplay';
import {
  resolveBattleMechAmmoExplosionPilotDamage,
  type CASEProtectionLevel,
} from '@/utils/gameplay/ammoTracking';
import { clearAttackLinks } from '@/utils/gameplay/attackLinks';
import { applyPilotDamage } from '@/utils/gameplay/damage';

import { buildDamageState } from '../SimulationRunnerState';
import { createGameEvent } from './utils';

interface IApplyAmmoExplosionPilotDamageOptions {
  readonly currentState: IGameState;
  readonly events: IGameEvent[];
  readonly gameId: string;
  readonly targetId: string;
  readonly sourceUnitId: string;
  readonly phase: GamePhase;
  readonly totalExplosionDamage: number;
  readonly caseProtection: CASEProtectionLevel;
  readonly optionalRules?: readonly string[];
  readonly d6Roller: () => number;
}

export function applyAmmoExplosionPilotDamage(
  options: IApplyAmmoExplosionPilotDamageOptions,
): { readonly currentState: IGameState; readonly pilotDestroyed: boolean } {
  const {
    caseProtection,
    currentState,
    d6Roller,
    events,
    gameId,
    phase,
    sourceUnitId,
    targetId,
    totalExplosionDamage,
  } = options;
  const target = currentState.units[targetId];
  // A crew that has left takes no more hits (TWGameManager.java:19004).
  if (!target || target.hasEjected) {
    return { currentState, pilotDestroyed: false };
  }

  const wounds = resolveBattleMechAmmoExplosionPilotDamage({
    totalDamage: totalExplosionDamage,
    caseProtection,
    pilotAbilities: target.abilities,
    optionalRules: options.optionalRules,
  });
  if (wounds <= 0) {
    return { currentState, pilotDestroyed: false };
  }

  const pilotDamage = applyPilotDamage(
    buildDamageState(target),
    wounds,
    'ammo_explosion',
    d6Roller,
  );
  const updatedState: IGameState = {
    ...currentState,
    units: {
      ...currentState.units,
      [targetId]: {
        ...target,
        pilotWounds: pilotDamage.state.pilotWounds,
        pilotConscious: pilotDamage.state.pilotConscious,
        ...(pilotDamage.state.crewSeats && {
          crewSeats: pilotDamage.state.crewSeats,
        }),
        edgePointsRemaining:
          pilotDamage.state.edgePointsRemaining ?? target.edgePointsRemaining,
        destroyed: pilotDamage.state.destroyed,
        destructionCause: pilotDamage.state.destructionCause,
      },
    },
  };

  events.push(
    createGameEvent(
      gameId,
      events.length,
      GameEventType.PilotHit,
      currentState.turn,
      phase,
      {
        unitId: targetId,
        wounds,
        totalWounds: pilotDamage.result.totalWounds,
        source: 'ammo_explosion' as const,
        consciousnessCheckRequired:
          pilotDamage.result.consciousnessCheckRequired,
        consciousnessCheckPassed: pilotDamage.result.conscious,
        knockedOutRoles: pilotDamage.result.knockedOutRoles,
        edgeReroll: pilotDamage.result.edgeReroll,
        edgeSuperseded: pilotDamage.result.edgeSuperseded,
        edgeTrigger: pilotDamage.result.edgeTrigger,
        edgePointsRemaining: pilotDamage.result.edgePointsRemaining,
      },
      sourceUnitId,
    ),
  );

  return {
    currentState: clearAttackLinks(updatedState, targetId),
    pilotDestroyed: pilotDamage.result.dead,
  };
}
