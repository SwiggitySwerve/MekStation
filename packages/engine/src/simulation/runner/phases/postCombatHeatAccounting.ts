import type { CriticalSlotManifest } from '@/utils/gameplay/criticalHitResolution';
import type { D6Roller } from '@/utils/gameplay/hitLocation';

import { getEngineCriticalHeat } from '@/constants/heat';
import {
  GameEventType,
  GamePhase,
  type IComponentDamageState,
  type IEnvironmentalConditions,
  type IGameEvent,
  type IGameState,
  type IHexGrid,
  type IUnitGameState,
} from '@/types/gameplay';
import { calculateEnvironmentalHeatModifier } from '@/utils/gameplay/environmentalModifiers';
import {
  getGridTerrainHeatEffect,
  legHeatSinkCapacity,
  workingHeatSinkCapacity,
  partialWingHeatCapacity,
  stealthArmorHeat,
} from '@/utils/gameplay/heat';
import { getHotDogHeatTargetNumberModifier } from '@/utils/gameplay/spaModifiers';

import type { IWeapon } from '../../ai/types';

import { SeededRandom } from '../../core/SeededRandom';
import {
  BASE_HEAT_SINKS,
  DEFAULT_COMPONENT_DAMAGE,
} from '../SimulationRunnerConstants';
import {
  computeMovementHeat,
  computeWeaponHeat,
} from './heatPhaseCalculations';
import { emitHeatThresholdEvents } from './heatThresholdEvents';
import { createD6Roller, createGameEvent } from './utils';
import { EXTERNAL_HEAT_CAP_PER_TURN } from './weaponAttackPlasmaCannon';

export interface IHeatEmissionContext {
  readonly events: IGameEvent[];
  readonly gameId: string;
  readonly random: SeededRandom;
  readonly d6Roller: D6Roller;
}

export interface IHeatAccounting {
  readonly componentDamage: IComponentDamageState;
  readonly externalHeat: number;
  readonly externalHeatThisTurn: number;
  readonly generated: number;
  readonly previousHeat: number;
  readonly newHeat: number;
  readonly dissipation: number;
  readonly baseDissipation: number;
  readonly waterBonus: number;
  readonly environmentalModifier: number;
  readonly heatGenerationReduction: number;
  readonly hotDogTargetNumberModifier: number;
  readonly source:
    | 'external'
    | 'engine_hit'
    | 'stealth_armor'
    | 'environment'
    | 'firing'
    | 'movement';
  readonly unitAfterHeatAccounting: IUnitGameState;
}

export function createHeatEmissionContext(options: {
  readonly events?: IGameEvent[];
  readonly gameId?: string;
  readonly random?: SeededRandom;
}): IHeatEmissionContext | undefined {
  const { events, gameId, random } = options;
  if (events === undefined || gameId === undefined || random === undefined) {
    return undefined;
  }

  return {
    events,
    gameId,
    random,
    d6Roller: createD6Roller(random),
  };
}

function selectGeneratedHeatSource(options: {
  readonly externalHeat: number;
  readonly engineHeat: number;
  readonly stealthHeat: number;
  readonly environmentHeat: number;
  readonly weaponHeat: number;
  readonly movementHeat: number;
}): IHeatAccounting['source'] {
  const {
    engineHeat,
    environmentHeat,
    externalHeat,
    movementHeat,
    stealthHeat,
    weaponHeat,
  } = options;
  if (externalHeat > 0) return 'external';
  if (engineHeat > 0) return 'engine_hit';
  if (stealthHeat > 0) return 'stealth_armor';
  if (environmentHeat > weaponHeat && environmentHeat > movementHeat) {
    return 'environment';
  }
  if (weaponHeat >= movementHeat) return 'firing';
  return 'movement';
}

export function computeHeatAccounting(options: {
  readonly manifest?: CriticalSlotManifest;
  readonly unit: IUnitGameState;
  readonly unitId: string;
  readonly declaredMovementHeat?: number;
  readonly weaponsByUnit?: ReadonlyMap<string, readonly IWeapon[]>;
  readonly grid?: IHexGrid;
  readonly environmentalConditions?: IEnvironmentalConditions;
}): IHeatAccounting {
  const { environmentalConditions, grid, unit, unitId, weaponsByUnit } =
    options;
  const weaponsFired = unit.weaponsFiredThisTurn ?? [];
  const weaponHeat = computeWeaponHeat(
    weaponsFired,
    weaponsByUnit?.get(unitId),
    unit.weaponQuirks,
  );
  // HeatResolver.java:87-109 and QuadVee.java:311-343 (MegaMek 48fcb2f64).
  // The move was priced with its actual mode, before clearing conversion state.
  const movementHeat =
    options.declaredMovementHeat ?? computeMovementHeat(unit);

  const componentDamage = unit.componentDamage ?? DEFAULT_COMPONENT_DAMAGE;
  const engineHeat = getEngineCriticalHeat(
    componentDamage.engineHits,
    unit.shutdown ?? false,
  );
  const stealthHeat = stealthArmorHeat(unit);
  const baseDissipation = workingHeatSinkCapacity(
    unit.heatSinks ?? BASE_HEAT_SINKS,
    unit.heatSinkType,
    componentDamage.heatSinksDestroyed,
  );
  const terrainHeatEffect = grid
    ? getGridTerrainHeatEffect(
        grid,
        unit.position,
        baseDissipation,
        unit.prone,
        legHeatSinkCapacity(unit, options.manifest),
      )
    : 0;
  const environmentHeat = Math.max(0, terrainHeatEffect);
  const waterBonus = Math.max(0, -terrainHeatEffect);
  const environmentalModifier =
    environmentalConditions !== undefined
      ? calculateEnvironmentalHeatModifier(environmentalConditions)
      : 0;
  const heatGenerationReduction = 0;
  const hotDogTargetNumberModifier = getHotDogHeatTargetNumberModifier(
    unit.abilities ?? [],
  );
  const pendingExternalHeat = Math.max(0, unit.pendingExternalHeat ?? 0);
  const previousExternalHeat = Math.max(0, unit.externalHeatThisTurn ?? 0);
  const remainingExternalHeat = Math.max(
    0,
    EXTERNAL_HEAT_CAP_PER_TURN - previousExternalHeat,
  );
  const externalHeat = Math.min(pendingExternalHeat, remainingExternalHeat);
  const externalHeatThisTurn = Math.min(
    EXTERNAL_HEAT_CAP_PER_TURN,
    previousExternalHeat + externalHeat,
  );

  const dissipation = Math.max(
    0,
    baseDissipation +
      partialWingHeatCapacity(
        unit,
        options.manifest ?? unit.criticalSlotManifest,
        environmentalConditions,
      ) +
      waterBonus +
      environmentalModifier +
      heatGenerationReduction,
  );

  const generated =
    weaponHeat +
    movementHeat +
    engineHeat +
    stealthHeat +
    environmentHeat +
    externalHeat;
  const previousHeat = unit.heat;
  const newHeat = Math.max(0, previousHeat + generated - dissipation);

  return {
    componentDamage,
    externalHeat,
    externalHeatThisTurn,
    generated,
    previousHeat,
    newHeat,
    dissipation,
    baseDissipation,
    waterBonus,
    environmentalModifier,
    heatGenerationReduction,
    hotDogTargetNumberModifier,
    source: selectGeneratedHeatSource({
      externalHeat,
      engineHeat,
      stealthHeat,
      environmentHeat,
      weaponHeat,
      movementHeat,
    }),
    unitAfterHeatAccounting: {
      ...unit,
      externalHeatThisTurn,
      pendingExternalHeat: 0,
    },
  };
}

export function emitHeatAccountingEvents(options: {
  readonly emission: IHeatEmissionContext | undefined;
  readonly state: IGameState;
  readonly unitId: string;
  readonly accounting: IHeatAccounting;
}): void {
  const { accounting, emission, state, unitId } = options;
  if (!emission) return;

  emission.events.push(
    createGameEvent(
      emission.gameId,
      emission.events.length,
      GameEventType.HeatGenerated,
      state.turn,
      GamePhase.Heat,
      {
        unitId,
        amount: accounting.generated,
        source: accounting.source,
        newTotal: accounting.newHeat,
        previousTotal: accounting.previousHeat,
        ammoExplosionRisk: accounting.newHeat >= 19,
      },
      unitId,
    ),
  );

  emission.events.push(
    createGameEvent(
      emission.gameId,
      emission.events.length,
      GameEventType.HeatDissipated,
      state.turn,
      GamePhase.Heat,
      {
        unitId,
        amount: accounting.dissipation === 0 ? 0 : -accounting.dissipation,
        source: 'dissipation',
        newTotal: accounting.newHeat,
        previousTotal: accounting.previousHeat,
        breakdown: {
          baseDissipation: accounting.baseDissipation,
          waterBonus: accounting.waterBonus,
          environmentalModifier: accounting.environmentalModifier,
          heatGenerationReduction: accounting.heatGenerationReduction,
        },
      },
      unitId,
    ),
  );

  emitHeatThresholdEvents({
    unitId,
    heat: accounting.newHeat,
    turn: state.turn,
    events: emission.events,
    gameId: emission.gameId,
  });
}
