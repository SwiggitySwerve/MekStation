import type { CriticalSlotManifest } from '@/utils/gameplay/criticalHitResolution/types';

import { holdsFireToLeave } from '@/engine/aiHoldFire';
import { sparedBy } from '@/engine/aiHonor';
import {
  chooseAntiMekOrder,
  type IAntiMekOrder,
  letGoOrder,
} from '@/engine/aiLegAttack';
import { chooseShelterFire, infantryInBuildings } from '@/engine/aiShelterFire';
import {
  GameEventType,
  GamePhase,
  type IEnvironmentalConditions,
  type IGameEvent,
  type IGameState,
  type IHexGrid,
  type IMovementCapability,
} from '@/types/gameplay';
import { selectPrimaryWeaponAttackTargetId } from '@/utils/gameplay/attackTargets';
import { swarmHostId } from '@/utils/gameplay/battlearmor/swarm';
import { torsoTwistPayload } from '@/utils/gameplay/gameSessionTorsoTwist';
import { turretTurnPayload } from '@/utils/gameplay/gameSessionVehiclePivot';
import { applyFacingChanged } from '@/utils/gameplay/gameState/actionLocking';
import { appendHexAttack } from '@/utils/gameplay/hexAttack';
import { isSmallUnit } from '@/utils/gameplay/infantry/identity';
import { sensorsDestroyedReason } from '@/utils/gameplay/sensorDamage';
import { getUnitOperability } from '@/utils/gameplay/unitOperability';
import {
  canClearTurretJam,
  turretJamClearedEvent,
  withTurretJamCleared,
} from '@/utils/gameplay/vehicleTurretLifecycle';
import {
  canClearWeaponJam,
  clearableWeaponJams,
  weaponJamClearedEvent,
  withWeaponJamCleared,
} from '@/utils/gameplay/vehicleWeaponJam';
import { entryAt } from '@/utils/indexed';

import type { IAttackEvent } from '../../ai/AIPlayerEvents';
import type { ITurnPlan } from '../../ai/AttackAI.twist';
import type { IAIPlayer } from '../../ai/IAIPlayer';
import type { IAIUnitState, IWeapon } from '../../ai/types';
import type { WeaponAttackManifestResolver } from './weaponAttackManifest';
import type { IDeclaredWeaponShot } from './weaponAttackShots';

import { withAttackSight } from '../../ai/AIAttackSight';
import { plannedShotOrders } from '../../ai/AISwitchedGear';
import { DEFAULT_GUNNERY } from '../SimulationRunnerConstants';
import { toAIUnitState } from '../SimulationRunnerSupport';
import { applyRunnerCombatLog, runnerCombatLog } from './runnerUnitFall';
import { createGameEvent } from './utils';
import {
  buildWeaponLookup,
  hasDeclaredWeaponAttackEvent,
  isInactiveWeaponPhaseUnit,
  weaponPhaseEnemyUnits,
} from './weaponAttackContext';
import {
  giveRunnerGearOrders,
  recordRunnerGearOrders,
} from './weaponAttackGear';
import { declareWeaponAttackMount } from './weaponAttackMount';
import { legalDeclaredTargetIdsForPrimarySelection } from './weaponAttackMountLegality';

/** Turn the torso or turrets as the attack asks and record it, as a session does. */
function applyPlannedTorsoTwist(
  options: {
    readonly currentState: IGameState;
    readonly unitId: string;
    readonly events: IGameEvent[];
    readonly gameId: string;
  },
  { secondaryFacing, frontTurretFacing }: ITurnPlan,
): IGameState {
  const { currentState, events, gameId, unitId } = options;
  const unit = entryAt(currentState.units, unitId);
  const turns = [
    ...(secondaryFacing === undefined
      ? []
      : [
          unit.combatState?.kind === 'vehicle'
            ? turretTurnPayload('main', secondaryFacing)
            : torsoTwistPayload(unit.facing, secondaryFacing),
        ]),
    ...(frontTurretFacing === undefined
      ? []
      : [turretTurnPayload('front', frontTurretFacing)]),
  ];
  return turns.reduce((state, turn) => {
    const payload = { unitId, ...turn };
    events.push(
      createGameEvent(
        gameId,
        events.length,
        GameEventType.FacingChanged,
        state.turn,
        GamePhase.WeaponAttack,
        payload,
        unitId,
      ),
    );
    return applyFacingChanged(state, payload);
  }, currentState);
}

/** A unit with nothing to fire clears a jam instead, turret first. */
function clearJamInstead(
  {
    currentState,
    events,
    gameId,
  }: Pick<
    Parameters<typeof declareWeaponAttacksForUnit>[0],
    'currentState' | 'events' | 'gameId'
  >,
  unit: IGameState['units'][string],
): IGameState {
  const at = [gameId, events.length, currentState.turn, unit.id] as const;
  const gun = clearableWeaponJams(unit).find((id) =>
    canClearWeaponJam(unit, id),
  );
  let cleared = unit;
  if (canClearTurretJam(unit)) {
    events.push(turretJamClearedEvent(...at));
    cleared = withTurretJamCleared(unit);
  } else if (gun !== undefined) {
    events.push(weaponJamClearedEvent(...at, gun));
    cleared = withWeaponJamCleared(unit, gun);
  } else {
    return currentState;
  }
  return {
    ...currentState,
    units: { ...currentState.units, [unit.id]: cleared },
  };
}

/**
 * Chooses and declares one unit's fire and switches its gear. Nothing is
 * resolved here; the state changes only by those orders, a torso twist or a
 * cleared jam.
 */
export function declareWeaponAttacksForUnit(options: {
  readonly currentState: IGameState;
  readonly unitId: string;
  readonly botPlayer: IAIPlayer;
  readonly allAIUnits: readonly IAIUnitState[];
  readonly events: IGameEvent[];
  readonly gameId: string;
  readonly d6Roller: () => number;
  readonly grid?: IHexGrid;
  readonly weaponsByUnit?: ReadonlyMap<string, readonly IWeapon[]>;
  readonly movementCapabilitiesByUnit?: ReadonlyMap<
    string,
    IMovementCapability
  >;
  readonly manifestsByUnit?: Map<string, CriticalSlotManifest>;
  readonly getOrSeedManifest: WeaponAttackManifestResolver;
  readonly environmentalConditions?: IEnvironmentalConditions;
  readonly optionalRules?: readonly string[];
}): {
  readonly state: IGameState;
  readonly shots: readonly IDeclaredWeaponShot[];
  /** What infantry does instead of firing. */
  readonly antiMek?: IAntiMekOrder;
  /** The unit shoots at a building, which ends its fire. */
  readonly shelled?: true;
  /** It leaves the map in peace, so it orders no artillery either. */
  readonly holdsFire?: true;
} {
  const unit = options.currentState.units[options.unitId];
  // A charging unit has no weapon turn (`physicalAttacks/chargeAndFire.ts`).
  if (
    !unit ||
    isInactiveWeaponPhaseUnit(unit) ||
    unit.madeMovementAttackThisTurn
  ) {
    return { state: options.currentState, shots: [] };
  }

  // A swarming squad's one order is to let go.
  if (swarmHostId(unit) !== undefined) {
    return {
      state: options.currentState,
      shots: [],
      antiMek: letGoOrder(unit) ?? undefined,
    };
  }

  if (
    holdsFireToLeave(
      { ...options, movementByUnit: options.movementCapabilitiesByUnit },
      unit.id,
    )
  )
    return {
      state: clearJamInstead(options, unit),
      shots: [],
      holdsFire: true,
    };

  const aiUnit = toAIUnitState(
    unit,
    options.weaponsByUnit?.get(options.unitId),
  );
  const spared = sparedBy(options, unit.side);
  const enemyUnits = weaponPhaseEnemyUnits({
    state: options.currentState,
    attacker: unit,
    allAIUnits: options.allAIUnits.filter(({ unitId }) => !spared.has(unitId)),
  });
  const shooter = withAttackSight(aiUnit, enemyUnits, options.grid, options);
  const blind = sensorsDestroyedReason(unit);
  const attackEvent = blind
    ? null
    : options.grid !== undefined
      ? options.botPlayer.playAttackPhase(
          shooter,
          enemyUnits,
          undefined,
          options.grid,
        )
      : options.botPlayer.playAttackPhase(shooter, enemyUnits);
  const fires = hasDeclaredWeaponAttackEvent(attackEvent);
  const antiMek = antiMekOrder(options, unit, fires ? attackEvent : null);
  if (antiMek) return { state: options.currentState, shots: [], antiMek };
  const shelled = shellShelter(options, shooter, enemyUnits, attackEvent);
  if (shelled) return { state: shelled, shots: [], shelled: true };
  const ordered = giveRunnerGearOrders({
    ...options,
    shooter,
    enemies: enemyUnits,
    attack: fires ? attackEvent : null,
  });
  if (!fires) {
    const state = blind
      ? ordered
      : clearJamInstead(
          { ...options, currentState: ordered },
          entryAt(ordered.units, options.unitId),
        );
    return { state, shots: [] };
  }

  const plannedState = applyPlannedTorsoTwist(
    { ...options, currentState: ordered },
    attackEvent.payload,
  );
  const declaredWeaponIds = attackEvent.payload.weapons;
  const hydratedWeapons = options.weaponsByUnit?.get(options.unitId);
  const weaponLookup = buildWeaponLookup(unit, hydratedWeapons);
  const primary = selectPrimaryWeaponAttackTargetId(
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

  const firedTargetIds = [
    ...new Set([
      ...(primary ? [primary] : []),
      ...declaredWeaponIds.map(
        (id) =>
          attackEvent.payload.weaponTargets?.[id] ??
          attackEvent.payload.targetId,
      ),
    ]),
  ];

  const shots: IDeclaredWeaponShot[] = [];
  const seenDeclaredWeaponIds = new Set<string>();
  for (const weaponId of declaredWeaponIds) {
    const shot = declareWeaponAttackMount({
      currentState: plannedState,
      events: options.events,
      gameId: options.gameId,
      unitId: options.unitId,
      weaponId,
      attackEvent,
      firedTargetIds,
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
    if (shot) shots.push(shot);
  }
  return { state: plannedState, shots };
}

/**
 * The state after the unit's shot at a building with infantry inside, turned as
 * the shot needs; undefined when its volley does more.
 */
function shellShelter(
  options: Parameters<typeof declareWeaponAttacksForUnit>[0],
  shooter: IAIUnitState,
  enemies: readonly IAIUnitState[],
  attack: IAttackEvent | null,
): IGameState | undefined {
  const { botPlayer, currentState, grid, unitId } = options;
  // Most battles have no such building: ask before copying the log.
  if (!grid || infantryInBuildings(currentState, enemies, grid).size === 0)
    return undefined;
  const weapons = options.weaponsByUnit?.get(unitId) ?? [];
  const choice = chooseShelterFire({
    session: runnerCombatLog(currentState, options),
    grid,
    unit: entryAt(currentState.units, unitId),
    weapons,
    shooter,
    enemies,
    botPlayer,
    attack,
  });
  if (!choice) return undefined;
  const { order, turns } = choice;
  const turned = applyPlannedTorsoTwist(
    {
      ...options,
      currentState: recordRunnerGearOrders(
        options,
        unitId,
        plannedShotOrders(turns),
      ),
    },
    order,
  );
  return applyRunnerCombatLog(turned, options, unitId, (log) =>
    appendHexAttack(log, order, weapons, grid).events.slice(log.events.length),
  );
}

/**
 * The leg attack or swarm that infantry makes instead of firing, on the
 * computer's rule for a player's battle; null for none.
 */
function antiMekOrder(
  options: Parameters<typeof declareWeaponAttacksForUnit>[0],
  unit: IGameState['units'][string],
  attack: IAttackEvent | null,
): IAntiMekOrder | null {
  if (!isSmallUnit(unit)) return null;
  const units = Object.values(options.currentState.units);
  const spared = sparedBy(options, unit.side);
  return chooseAntiMekOrder({
    unit,
    enemies: units.filter(
      (enemy) =>
        enemy.side !== unit.side &&
        !spared.has(enemy.id) &&
        getUnitOperability(enemy).onField,
    ),
    attack,
    weapons: options.weaponsByUnit?.get(unit.id) ?? [],
    gunnery: unit.gunnery ?? DEFAULT_GUNNERY,
    piloting: unit.piloting,
    tonnageByUnit: new Map(
      units.flatMap(({ id, tonnage }) =>
        tonnage === undefined ? [] : [[id, tonnage] as const],
      ),
    ),
    grid: options.grid,
  });
}
