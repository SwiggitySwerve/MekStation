import type { CriticalSlotManifest } from '@/utils/gameplay/criticalHitResolution/types';

import {
  type IEnvironmentalConditions,
  IGameEvent,
  IGameState,
  IHexGrid,
} from '@/types/gameplay';
import { sensorsDestroyedReason } from '@/utils/gameplay/sensorDamage';

import type { IAIPlayer } from '../../ai/IAIPlayer';
import type { IAIUnitState, IWeapon } from '../../ai/types';
import type { WeaponAttackManifestResolver } from './weaponAttackManifest';

import { withAttackSight } from '../../ai/AIAttackSight';
import { toAIUnitState } from '../SimulationRunnerSupport';
import {
  buildWeaponLookup,
  hasDeclaredWeaponAttackEvent,
  isInactiveWeaponPhaseUnit,
  selectPrimaryWeaponAttackTargetId,
  weaponPhaseEnemyUnits,
} from './weaponAttackContext';
import { runWeaponAttackMount } from './weaponAttackMount';
import { legalDeclaredTargetIdsForPrimarySelection } from './weaponAttackMountLegality';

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
    return options.currentState;
  }

  const declaredWeaponIds = attackEvent.payload.weapons;
  const hydratedWeapons = options.weaponsByUnit?.get(options.unitId);
  const weaponLookup = buildWeaponLookup(unit, hydratedWeapons);
  const primaryTargetId = selectPrimaryWeaponAttackTargetId(
    options.currentState,
    options.unitId,
    legalDeclaredTargetIdsForPrimarySelection({
      currentState: options.currentState,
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

  let currentState = options.currentState;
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
