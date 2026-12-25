import { getShutdownTN, HEAT_THRESHOLDS } from '@/constants/heat';
import {
  GameEventType,
  GamePhase,
  type IComponentDamageState,
  type IGameState,
  type IUnitGameState,
} from '@/types/gameplay';
import { clearAttackLinks } from '@/utils/gameplay/attackLinks';
import {
  techOfficerHeatModifier,
  wokenPilot,
} from '@/utils/gameplay/crewSeats';
import { type CriticalSlotManifest } from '@/utils/gameplay/criticalHitResolution';
import { rollBlueShield } from '@/utils/gameplay/equipmentSwitch';
import { createPilotWakeUpRolledEvent } from '@/utils/gameplay/gameEvents';
import { applyEvent } from '@/utils/gameplay/gameState';
import {
  rollRadicalHeatSinks,
  withRadicalHeatSinksChecked,
} from '@/utils/gameplay/gameState/radicalHeatSinks';
import { appendMaxTechHeatCritical } from '@/utils/gameplay/heatCriticalDamage';
import { rollPilotWakeUps } from '@/utils/gameplay/pilotWakeUp';
import { getHeatShutdownCheck } from '@/utils/gameplay/shutdownStartup';
import { entryAt } from '@/utils/indexed';

import type { IWeapon } from '../../ai/types';
import type { IHeatEmissionContext } from './postCombatHeatAccounting';

import { applyHeatInducedAmmoExplosions } from './heatAmmoExplosions';
import { applyRunnerHeatPilotDamage } from './heatPilotDamage';
import { queueRunnerShutdownPSR } from './heatShutdownPsr';
import { applyRunnerStartupAttempt } from './heatStartup';
import { applyRunnerCombatLog } from './runnerUnitFall';
import { createGameEvent } from './utils';
import { createWeaponAttackManifestResolver } from './weaponAttackManifest';

export type CriticalSlotManifestsByUnit = Map<string, CriticalSlotManifest>;

export function wakePilotIfConsciousnessReturns(options: {
  readonly unit: IUnitGameState;
  readonly turn: number;
  readonly emission: IHeatEmissionContext | undefined;
}): IUnitGameState {
  const { emission, turn, unit } = options;
  if (!emission) return unit;
  const { d6Roller, events, gameId } = emission;
  return rollPilotWakeUps(unit, events, turn, d6Roller).reduce((now, roll) => {
    events.push(
      createPilotWakeUpRolledEvent({
        gameId,
        sequence: events.length,
        turn,
        phase: GamePhase.Heat,
        ...roll,
      }),
    );
    return roll.awake ? wokenPilot(now, roll.crewRole) : now;
  }, unit);
}

export function applyHeatStartup(options: {
  readonly unit: IUnitGameState;
  readonly unitId: string;
  readonly heat: number;
  readonly turn: number;
  readonly hotDogTargetNumberModifier: number;
  readonly emission: IHeatEmissionContext | undefined;
}): IUnitGameState {
  const { emission, heat, hotDogTargetNumberModifier, turn, unit, unitId } =
    options;

  return applyRunnerStartupAttempt({
    unit,
    unitId,
    heat,
    turn,
    events: emission?.events,
    gameId: emission?.gameId,
    d6Roller: emission?.d6Roller,
    hotDogTargetNumberModifier,
  });
}

export function applyHeatShutdownCheck(options: {
  readonly unit: IUnitGameState;
  readonly unitId: string;
  readonly heat: number;
  readonly turn: number;
  readonly hotDogTargetNumberModifier: number;
  readonly emission: IHeatEmissionContext | undefined;
}): { readonly unit: IUnitGameState; readonly shutdown: boolean } {
  const { emission, heat, hotDogTargetNumberModifier, turn, unit, unitId } =
    options;
  let shutdown = unit.shutdown ?? false;
  const shutdownTargetNumber = getShutdownTN(
    heat,
    hotDogTargetNumberModifier + techOfficerHeatModifier(unit),
  );

  if (
    unit.shutdown ||
    !emission ||
    (shutdownTargetNumber <= 0 && heat < HEAT_THRESHOLDS.AUTO_SHUTDOWN)
  ) {
    return { unit, shutdown };
  }

  const check = getHeatShutdownCheck(unit, heat);
  const automatic = check !== 'roll';
  let roll = 0;
  let shutdownOccurred = automatic;
  if (!automatic) {
    roll = emission.d6Roller() + emission.d6Roller();
    shutdownOccurred = roll < shutdownTargetNumber;
  }

  emission.events.push(
    createGameEvent(
      emission.gameId,
      emission.events.length,
      GameEventType.ShutdownCheck,
      turn,
      GamePhase.Heat,
      {
        unitId,
        heatLevel: heat,
        targetNumber: automatic ? Infinity : shutdownTargetNumber,
        roll,
        shutdownOccurred,
        automatic,
      },
      unitId,
    ),
  );

  if (!shutdownOccurred) {
    return { unit, shutdown };
  }

  shutdown = true;
  if (check === 'crew-inactive') {
    return { unit, shutdown };
  }
  return {
    unit: queueRunnerShutdownPSR({
      unit,
      unitId,
      turn,
      events: emission.events,
      gameId: emission.gameId,
    }),
    shutdown,
  };
}

export function applyHeatAmmoExplosions(options: {
  readonly currentState: IGameState;
  readonly unit: IUnitGameState;
  readonly unitId: string;
  readonly heat: number;
  readonly emission: IHeatEmissionContext | undefined;
  readonly weaponsByUnit?: ReadonlyMap<string, readonly IWeapon[]>;
  readonly targetNumberModifier: number;
  readonly maxTechHeatScale?: boolean;
  readonly manifestsByUnit?: CriticalSlotManifestsByUnit;
  readonly optionalRules?: readonly string[];
}): { readonly state: IGameState; readonly unit: IUnitGameState } {
  const {
    currentState,
    emission,
    heat,
    maxTechHeatScale,
    targetNumberModifier,
    unit,
    unitId,
    weaponsByUnit,
  } = options;
  if (!emission) {
    return { state: currentState, unit };
  }

  const state = applyHeatInducedAmmoExplosions({
    currentState,
    unit,
    unitId,
    heat,
    events: emission.events,
    gameId: emission.gameId,
    d6Roller: emission.d6Roller,
    unitWeapons: weaponsByUnit?.get(unitId),
    targetNumberModifier,
    maxTechHeatScale,
    manifestsByUnit: options.manifestsByUnit,
    optionalRules: options.optionalRules,
  });
  return { state, unit: entryAt(state.units, unitId) };
}

export function applyHeatPilotDamage(options: {
  readonly unit: IUnitGameState;
  readonly unitId: string;
  readonly heat: number;
  readonly turn: number;
  readonly componentDamage: IComponentDamageState;
  readonly hotDogTargetNumberModifier: number;
  readonly maxTechHeatScale?: boolean;
  readonly emission: IHeatEmissionContext | undefined;
}): IUnitGameState {
  const {
    componentDamage,
    emission,
    heat,
    hotDogTargetNumberModifier,
    maxTechHeatScale,
    turn,
    unit,
    unitId,
  } = options;

  return applyRunnerHeatPilotDamage({
    unit,
    unitId,
    heat,
    lifeSupportHits: componentDamage.lifeSupport ?? 0,
    turn,
    events: emission?.events,
    gameId: emission?.gameId,
    d6Roller: emission?.d6Roller,
    hotDogTargetNumberModifier,
    maxTechHeatScale,
  });
}

/** The critical hit of the advanced heat scale, as in a player's battle. */
export function applyHeatCriticalDamage(options: {
  readonly state: IGameState;
  readonly unitId: string;
  readonly heat: number;
  readonly hotDogTargetNumberModifier: number;
  readonly maxTechHeatScale?: boolean;
  readonly manifestsByUnit?: CriticalSlotManifestsByUnit;
  readonly optionalRules?: readonly string[];
  readonly emission: IHeatEmissionContext | undefined;
}): IGameState {
  const { emission, heat, state, unitId } = options;
  if (!options.maxTechHeatScale || !emission) return state;
  // A unit without slots of its own remembers a hit on the stock ones.
  if (!state.units[unitId]?.criticalSlotManifest)
    createWeaponAttackManifestResolver(options.manifestsByUnit)(unitId);

  return applyRunnerCombatLog(
    state,
    {
      events: emission.events,
      gameId: emission.gameId,
      manifestsByUnit: options.manifestsByUnit,
      optionalRules: options.optionalRules,
    },
    unitId,
    (log) =>
      appendMaxTechHeatCritical(log, {
        unitId,
        heat,
        d6Roller: emission.d6Roller,
        locationIndexRoller: () => emission.random.nextInt(8),
        targetNumberModifier: options.hotDogTargetNumberModifier,
      }).events.slice(log.events.length),
  );
}

export function commitHeatPhaseUnit(options: {
  readonly state: IGameState;
  readonly unitId: string;
  readonly unit: IUnitGameState;
  readonly heat: number;
  readonly shutdown: boolean;
}): IGameState {
  const { heat, shutdown, state, unit, unitId } = options;
  const nextState = {
    ...state,
    units: {
      ...state.units,
      [unitId]: {
        ...unit,
        heat,
        shutdown,
      },
    },
  };

  return clearAttackLinks(nextState, unitId);
}

/** Roll for switched on radical heat sinks, as a player's battle does. */
export function applyHeatRadicalSinks(options: {
  readonly unit: IUnitGameState;
  readonly turn: number;
  readonly emission: IHeatEmissionContext | undefined;
}): IUnitGameState {
  const { emission, turn, unit } = options;
  if (!emission) return unit;
  const payload = rollRadicalHeatSinks(
    unit,
    () => emission.d6Roller() + emission.d6Roller(),
  );
  if (!payload) return unit;
  emission.events.push(
    createGameEvent(
      emission.gameId,
      emission.events.length,
      GameEventType.RadicalHeatSinksChecked,
      turn,
      GamePhase.Heat,
      payload,
      unit.id,
    ),
  );
  return withRadicalHeatSinksChecked(unit, payload);
}

/** Count and roll for an active Blue Shield, as a player's battle does. */
export function applyHeatBlueShield(
  state: IGameState,
  unitId: string,
  emission: IHeatEmissionContext | undefined,
): IGameState {
  if (!emission) return state;
  const payload = rollBlueShield(
    entryAt(state.units, unitId),
    () => emission.d6Roller() + emission.d6Roller(),
  );
  if (!payload) return state;
  const event = createGameEvent(
    emission.gameId,
    emission.events.length,
    GameEventType.BlueShieldChecked,
    state.turn,
    GamePhase.Heat,
    payload,
    unitId,
  );
  emission.events.push(event);
  return applyEvent(state, event);
}
