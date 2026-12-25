import type { CriticalSlotManifest } from '@/utils/gameplay/criticalHitResolution';
import type { D6Roller } from '@/utils/gameplay/hitLocation';

import { BASE_HEAT_SINKS } from '@/constants/heat';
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
import { isRepresentedAerospaceAirborne } from '@/utils/gameplay/combatAirborne';
import { coolantPodUse } from '@/utils/gameplay/coolantPods';
import { tracksHeat } from '@/utils/gameplay/damage/plasmaCannon';
import {
  externalHeatTaken,
  hasIntactHeatDissipatingArmor,
} from '@/utils/gameplay/damage/targetHeat';
import { empInterferenceHeat } from '@/utils/gameplay/empInterference';
import { calculateEnvironmentalHeatModifier } from '@/utils/gameplay/environmentalModifiers';
import { flawedCoolingHeat } from '@/utils/gameplay/flawedCooling';
import {
  ppcCapacitorHeat,
  vibrobladeHeat,
} from '@/utils/gameplay/gameState/switchedEquipmentState';
import {
  getGridTerrainHeatEffect,
  getWaterCoolingBonus,
  legHeatSinkCapacity,
  workingHeatSinkCapacity,
  partialWingHeatCapacity,
  engineHitHeat,
  stealthArmorHeat,
} from '@/utils/gameplay/heat';
import { combatComputerCooling } from '@/utils/gameplay/quirkModifiers';
import {
  radicalHeatSinkCooling,
  radicalHeatSinkDamageHeat,
} from '@/utils/gameplay/radicalHeatSinks';
import { getHotDogHeatTargetNumberModifier } from '@/utils/gameplay/spaModifiers';
import { shockInterferenceHeat } from '@/utils/gameplay/tasers';
import { unitWaterDepth } from '@/utils/gameplay/unitInWater';

import type { IWeapon } from '../../ai/types';
import type { SeededRandom } from '../../core/SeededRandom';

import { DEFAULT_COMPONENT_DAMAGE } from '../SimulationRunnerConstants';
import {
  computeMovementHeat,
  computeWeaponHeat,
} from './heatPhaseCalculations';
import { emitHeatThresholdEvents } from './heatThresholdEvents';
import { createD6Roller, createGameEvent } from './utils';

export interface IHeatEmissionContext {
  readonly events: IGameEvent[];
  readonly gameId: string;
  readonly random: SeededRandom;
  readonly d6Roller: D6Roller;
}

interface IHeatAccounting {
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
  /** The pod the unit spends this turn, if it does. */
  readonly podUse?: ReturnType<typeof coolantPodUse>;
  readonly hotDogTargetNumberModifier: number;
  readonly source:
    | 'external'
    | 'engine_hit'
    | 'stealth_armor'
    | 'emp_interference'
    | 'shock_interference'
    | 'flawed_cooling'
    | 'environment'
    | 'firing'
    | 'movement';
  readonly unitAfterHeatAccounting: IUnitGameState;
}

export function createHeatEmissionContext(options: {
  readonly events: IGameEvent[];
  readonly gameId: string;
  readonly random: SeededRandom;
}): IHeatEmissionContext {
  const { events, gameId, random } = options;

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
  readonly empHeat: number;
  readonly shockHeat: number;
  readonly coolingFlawHeat: number;
  readonly environmentHeat: number;
  readonly weaponHeat: number;
  readonly movementHeat: number;
}): IHeatAccounting['source'] {
  const {
    coolingFlawHeat,
    empHeat,
    engineHeat,
    environmentHeat,
    externalHeat,
    movementHeat,
    shockHeat,
    stealthHeat,
    weaponHeat,
  } = options;
  if (externalHeat > 0) return 'external';
  if (engineHeat > 0) return 'engine_hit';
  if (stealthHeat > 0) return 'stealth_armor';
  if (empHeat > 0) return 'emp_interference';
  if (shockHeat > 0) return 'shock_interference';
  if (coolingFlawHeat > 0) return 'flawed_cooling';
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
  /** Heat of this turn's tries to stand up. */
  readonly standUpHeat?: number;
  /** Heat of the fires this turn's moves went through. */
  readonly fireCrossingHeat?: number;
  /** Weapons declared in Pulse mode this turn. */
  readonly pulsedWeaponIds?: ReadonlySet<string>;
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
    options.pulsedWeaponIds,
  );
  // Capacitors and switched on vibroblades count with the fire, as in a
  // player's battle (HeatResolver.java:429-448).
  const gearHeat = ppcCapacitorHeat(unit) + vibrobladeHeat(unit);
  // HeatResolver.java:87-109 and QuadVee.java:311-343 (MegaMek 48fcb2f64).
  // The move was priced with its actual mode, before clearing conversion state.
  const movementHeat =
    (options.declaredMovementHeat ?? computeMovementHeat(unit)) +
    (options.standUpHeat ?? 0);

  const componentDamage = unit.componentDamage ?? DEFAULT_COMPONENT_DAMAGE;
  const engineHeat = engineHitHeat(unit);
  const stealthHeat = stealthArmorHeat(unit);
  const empHeat = empInterferenceHeat(unit);
  const shockHeat = shockInterferenceHeat(unit);
  // HeatResolver.java:488-495.
  const coolingFlawHeat = flawedCoolingHeat(unit);
  const radicalDamageHeat = radicalHeatSinkDamageHeat(unit, weaponHeat > 0);
  const workingSinks =
    (unit.heatSinks ?? BASE_HEAT_SINKS) -
    (componentDamage.heatSinksDestroyed ?? 0);
  const radicalCooling = radicalHeatSinkCooling(unit, workingSinks);
  const baseDissipation = workingHeatSinkCapacity(
    unit.heatSinks ?? BASE_HEAT_SINKS,
    unit.heatSinkType,
    componentDamage.heatSinksDestroyed,
  );
  const terrainHeatEffect =
    grid && !isRepresentedAerospaceAirborne(unit)
      ? getGridTerrainHeatEffect(grid, unit.position)
      : 0;
  const heatArmor = hasIntactHeatDissipatingArmor(unit);
  // HeatResolver.java:416-427.
  const environmentHeat = Math.floor(
    Math.max(0, terrainHeatEffect) / (heatArmor ? 2 : 1),
  );
  const waterBonus = getWaterCoolingBonus(
    unitWaterDepth(grid, unit),
    baseDissipation,
    unit.prone,
    legHeatSinkCapacity(unit, options.manifest),
  );
  const environmentalModifier =
    environmentalConditions !== undefined
      ? calculateEnvironmentalHeatModifier(environmentalConditions, heatArmor)
      : 0;
  const hotDogTargetNumberModifier = getHotDogHeatTargetNumberModifier(
    unit.abilities ?? [],
  );
  const externalHeat = externalHeatTaken(
    unit,
    environmentHeat,
    options.fireCrossingHeat,
  );
  const externalHeatThisTurn =
    Math.max(0, unit.externalHeatThisTurn ?? 0) + externalHeat;

  // Only 'Mechs and aerospace fighters keep heat (Entity.java:6046-6047).
  const made =
    weaponHeat +
    gearHeat +
    radicalDamageHeat +
    movementHeat +
    engineHeat +
    stealthHeat +
    empHeat +
    shockHeat +
    coolingFlawHeat +
    environmentHeat +
    externalHeat;
  const generated = tracksHeat(unit) ? made : 0;
  const heatGenerationReduction = combatComputerCooling(unit, generated);
  const withoutPod = Math.max(
    0,
    baseDissipation +
      partialWingHeatCapacity(
        unit,
        options.manifest ?? unit.criticalSlotManifest,
        environmentalConditions,
      ) +
      radicalCooling +
      waterBonus +
      environmentalModifier +
      heatGenerationReduction,
  );

  const previousHeat = unit.heat;
  const podUse = coolantPodUse(
    unit,
    previousHeat + generated - withoutPod,
    workingSinks,
  );
  const dissipation = withoutPod + (podUse?.cooling ?? 0);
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
    podUse,
    hotDogTargetNumberModifier,
    source: selectGeneratedHeatSource({
      externalHeat,
      engineHeat,
      stealthHeat,
      empHeat,
      shockHeat,
      coolingFlawHeat,
      environmentHeat,
      weaponHeat: weaponHeat + gearHeat,
      movementHeat,
    }),
    unitAfterHeatAccounting: {
      ...unit,
      externalHeatThisTurn,
      pendingExternalHeat: 0,
      ...(podUse && {
        ammoState: {
          ...unit.ammoState,
          [podUse.pod.binId]: { ...podUse.pod, remainingRounds: 0 },
        },
      }),
    },
  };
}

export function emitHeatAccountingEvents(options: {
  readonly emission: IHeatEmissionContext;
  readonly state: IGameState;
  readonly unitId: string;
  readonly accounting: IHeatAccounting;
}): void {
  const { accounting, emission, state, unitId } = options;
  const unit = state.units[unitId];
  if (unit && !tracksHeat(unit) && accounting.previousHeat === 0) return;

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
          ...(accounting.podUse && { coolantPod: accounting.podUse.cooling }),
        },
      },
      unitId,
    ),
  );
  if (accounting.podUse)
    emission.events.push(
      createGameEvent(
        emission.gameId,
        emission.events.length,
        GameEventType.AmmoConsumed,
        state.turn,
        GamePhase.Heat,
        {
          unitId,
          binId: accounting.podUse.pod.binId,
          weaponType: accounting.podUse.pod.weaponType,
          roundsConsumed: 1,
          roundsRemaining: 0,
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
