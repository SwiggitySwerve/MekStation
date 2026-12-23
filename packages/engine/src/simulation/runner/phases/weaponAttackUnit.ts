import type { CriticalSlotManifest } from '@/utils/gameplay/criticalHitResolution/types';

import {
  GameEventType,
  GamePhase,
  type IEnvironmentalConditions,
  IGameEvent,
  IGameState,
  IHexGrid,
} from '@/types/gameplay';
import { torsoTwistPayload } from '@/utils/gameplay/gameSessionTorsoTwist';
import { applyFacingChanged } from '@/utils/gameplay/gameState/actionLocking';
import { sensorsDestroyedReason } from '@/utils/gameplay/sensorDamage';
import {
  canClearTurretJam,
  turretJamClearedEvent,
  withTurretJamCleared,
} from '@/utils/gameplay/vehicleTurretLifecycle';

import type { IAttackEvent } from '../../ai/AIPlayerEvents';
import type { IAIPlayer } from '../../ai/IAIPlayer';
import type { IAIUnitState, IWeapon } from '../../ai/types';
import type { WeaponAttackManifestResolver } from './weaponAttackManifest';

import { withAttackSight } from '../../ai/AIAttackSight';
import { toAIUnitState } from '../SimulationRunnerSupport';
import { createGameEvent } from './utils';
import {
  buildWeaponLookup,
  hasDeclaredWeaponAttackEvent,
  isInactiveWeaponPhaseUnit,
  selectPrimaryWeaponAttackTargetId,
  weaponPhaseEnemyUnits,
} from './weaponAttackContext';
import { runWeaponAttackMount } from './weaponAttackMount';
import { legalDeclaredTargetIdsForPrimarySelection } from './weaponAttackMountLegality';

/** Turn the torso as the attack asks and record it, as a session does. */
function applyPlannedTorsoTwist(
  options: {
    readonly currentState: IGameState;
    readonly unitId: string;
    readonly events: IGameEvent[];
    readonly gameId: string;
  },
  { payload: { secondaryFacing } }: IAttackEvent,
): IGameState {
  const { currentState, events, gameId, unitId } = options;
  if (secondaryFacing === undefined) return currentState;
  const payload = {
    unitId,
    ...torsoTwistPayload(currentState.units[unitId].facing, secondaryFacing),
  };
  events.push(
    createGameEvent(
      gameId,
      events.length,
      GameEventType.FacingChanged,
      currentState.turn,
      GamePhase.WeaponAttack,
      payload,
      unitId,
    ),
  );
  return applyFacingChanged(currentState, payload);
}

/** A unit with nothing to fire clears its jammed turrets instead. */
function clearTurretJamInstead(
  {
    currentState,
    events,
    gameId,
  }: Pick<
    Parameters<typeof runWeaponAttackForUnit>[0],
    'currentState' | 'events' | 'gameId'
  >,
  unit: IGameState['units'][string],
): IGameState {
  if (!canClearTurretJam(unit)) return currentState;
  events.push(
    turretJamClearedEvent(gameId, events.length, currentState.turn, unit.id),
  );
  return {
    ...currentState,
    units: { ...currentState.units, [unit.id]: withTurretJamCleared(unit) },
  };
}

export function runWeaponAttackForUnit(options: {
  readonly currentState: IGameState;
  readonly unitId: string;
  readonly botPlayer: IAIPlayer;
  readonly allAIUnits: readonly IAIUnitState[];
  readonly events: IGameEvent[];
  readonly gameId: string;
  readonly d6Roller: () => number;
  readonly grid?: IHexGrid;
  readonly weaponsByUnit?: ReadonlyMap<string, readonly IWeapon[]>;
  readonly manifestsByUnit?: Map<string, CriticalSlotManifest>;
  readonly getOrSeedManifest: WeaponAttackManifestResolver;
  readonly environmentalConditions?: IEnvironmentalConditions;
  readonly optionalRules?: readonly string[];
}): IGameState {
  const unit = options.currentState.units[options.unitId];
  if (isInactiveWeaponPhaseUnit(unit) || sensorsDestroyedReason(unit)) {
    return options.currentState;
  }

  const aiUnit = toAIUnitState(
    unit,
    options.weaponsByUnit?.get(options.unitId),
  );
  const enemyUnits = weaponPhaseEnemyUnits({
    state: options.currentState,
    attacker: unit,
    allAIUnits: [...options.allAIUnits],
  });
  const shooter = withAttackSight(aiUnit, enemyUnits, options.grid, options);
  const attackEvent =
    options.grid !== undefined
      ? options.botPlayer.playAttackPhase(
          shooter,
          enemyUnits,
          undefined,
          options.grid,
        )
      : options.botPlayer.playAttackPhase(shooter, enemyUnits);
  if (!hasDeclaredWeaponAttackEvent(attackEvent)) {
    return clearTurretJamInstead(options, unit);
  }

  const plannedState = applyPlannedTorsoTwist(options, attackEvent);
  const declaredWeaponIds = attackEvent.payload.weapons;
  const hydratedWeapons = options.weaponsByUnit?.get(options.unitId);
  const weaponLookup = buildWeaponLookup(unit, hydratedWeapons);
  const primaryTargetId = selectPrimaryWeaponAttackTargetId(
    plannedState,
    options.unitId,
    legalDeclaredTargetIdsForPrimarySelection({
      currentState: plannedState,
      manifestsByUnit: options.manifestsByUnit,
      events: options.events,
      unitId: options.unitId,
      attackEvent,
      hydratedWeapons,
      weaponLookup,
      grid: options.grid,
      optionalRules: options.optionalRules,
    }),
  );

  let currentState = plannedState;
  const seenDeclaredWeaponIds = new Set<string>();
  for (const weaponId of declaredWeaponIds) {
    const mountResult = runWeaponAttackMount({
      currentState,
      events: options.events,
      gameId: options.gameId,
      unitId: options.unitId,
      weaponId,
      attackEvent,
      primaryTargetId,
      hydratedWeapons,
      weaponLookup,
      seenDeclaredWeaponIds,
      d6Roller: options.d6Roller,
      grid: options.grid,
      optionalRules: options.optionalRules,
      manifestsByUnit: options.manifestsByUnit,
      getOrSeedManifest: options.getOrSeedManifest,
      weaponsByUnit: options.weaponsByUnit,
      environmentalConditions: options.environmentalConditions,
    });
    seenDeclaredWeaponIds.add(weaponId);
    currentState = mountResult.state;
    if (mountResult.stopUnitAttack) break;
  }
  return currentState;
}
