import type { CriticalSlotManifest } from '@/utils/gameplay/criticalHitResolution';

import {
  GameEventType,
  GamePhase,
  type IGameEvent,
  type IGameState,
  type IHexCoordinate,
  type IHexGrid,
} from '@/types/gameplay';
import { applyEvent } from '@/utils/gameplay/gameState';
import { applyEmpMinefieldEffectApplied } from '@/utils/gameplay/gameState/statusReplay';
import { applyMinefieldChanged } from '@/utils/gameplay/gameState/terrainReducer';
import { type D6Roller } from '@/utils/gameplay/hitLocation';
import {
  blastMechLegs,
  enterMinedHex,
  enterMinedSteps,
  type IMineHost,
} from '@/utils/gameplay/minefields/mineEntry';
import {
  type IVehicleMineInput,
  vehicleMineBlow,
  vehicleMineMotive,
} from '@/utils/gameplay/minefields/vehicleMineEvents';
import { entryAt } from '@/utils/indexed';

import {
  applyInfernoMinefieldExternalHeatToBattleMech,
  applyMineBlowToBattleMech,
  settleMineDamage,
} from './movementMineDamage';
import { queueMinePSR } from './movementMineDamageEvents';
import { createGameEvent } from './utils';

type MineBearingMovementStep = {
  readonly kind: string;
  readonly index: number;
  readonly from?: IHexCoordinate;
  readonly to?: IHexCoordinate;
  readonly terrainEntered?: string;
};

const DEFAULT_D6_ROLLER: D6Roller = () => 6;

interface IRunnerMineOptions {
  currentState: IGameState;
  events: IGameEvent[];
  gameId: string;
  grid?: IHexGrid;
  unitId: string;
  phase?: GamePhase;
  d6Roller?: D6Roller;
  manifestsByUnit?: Map<string, CriticalSlotManifest>;
}

/** The runner keeps its own state and event list; this records mines in both. */
function runRunnerMines(
  options: IRunnerMineOptions,
  run: (host: IMineHost) => void,
): IGameState {
  const { events, gameId, grid, manifestsByUnit } = options;
  const phase = options.phase ?? GamePhase.Movement;
  let currentState = options.currentState;
  const emit = (
    type: GameEventType,
    payload: IGameEvent['payload'],
    actorId: string | undefined,
  ): void => {
    events.push(
      createGameEvent(
        gameId,
        events.length,
        type,
        currentState.turn,
        phase,
        payload,
        actorId,
      ),
    );
  };

  const vehicleInput = (unitId: string): IVehicleMineInput => ({
    gameId,
    turn: currentState.turn,
    phase,
    history: events,
    unit: entryAt(currentState.units, unitId),
    d6Roller: options.d6Roller ?? DEFAULT_D6_ROLLER,
    grid: options.grid,
  });
  const record = (made: readonly IGameEvent[]): void => {
    for (const event of made) {
      events.push(event);
      currentState = applyEvent(currentState, event);
    }
  };

  run({
    state: () => currentState,
    grid: grid ?? { config: { radius: 0 }, hexes: new Map() },
    d6Roller: options.d6Roller ?? DEFAULT_D6_ROLLER,
    tonnageOf: (unitId) => currentState.units[unitId]?.tonnage,
    strikeMech: (unitId, location, damage) => {
      const blow = applyMineBlowToBattleMech({
        currentState,
        events,
        gameId,
        unitId,
        location,
        damage,
        phase,
        d6Roller: options.d6Roller ?? DEFAULT_D6_ROLLER,
        manifestsByUnit,
      });
      currentState = blow.state;
      return blow.locationDamages;
    },
    settleMech: (unitId) => {
      currentState = settleMineDamage({
        currentState,
        events,
        gameId,
        unitId,
        phase,
      });
    },
    strikeVehicle: (unitId, damage) => {
      record(vehicleMineBlow(vehicleInput(unitId), damage));
    },
    shakeVehicleMotive: (unitId) => {
      record(vehicleMineMotive(vehicleInput(unitId)));
    },
    queuePsr: (unitId, psr) => {
      currentState = queueMinePSR({
        currentState,
        events,
        gameId,
        phase,
        unitId,
        psr,
      });
    },
    emp: (effect) => {
      emit(GameEventType.EmpMinefieldEffectApplied, effect, effect.unitId);
      currentState = applyEmpMinefieldEffectApplied(currentState, effect);
    },
    infernoHeat: (unitId, heat) => {
      currentState = applyInfernoMinefieldExternalHeatToBattleMech({
        currentState,
        unitId,
        externalHeat: heat,
      });
    },
    changeMinefield: (payload) => {
      emit(GameEventType.MinefieldChanged, payload, payload.sourceUnitId);
      currentState = applyMinefieldChanged(currentState, payload);
    },
  });

  return currentState;
}

export function applyMovementMinefieldEffects(
  options: Omit<IRunnerMineOptions, 'phase'> & {
    steps: readonly MineBearingMovementStep[];
  },
): IGameState {
  return runRunnerMines(options, (host) =>
    enterMinedSteps(host, options.unitId, options.steps),
  );
}

export function applyRepresentedMinefieldEntryDamage(
  options: IRunnerMineOptions & {
    to: IHexCoordinate;
    isGroundEntry?: boolean;
    terrainEntered?: string;
  },
): IGameState {
  return runRunnerMines(options, (host) =>
    enterMinedHex(host, options.unitId, options.to, {
      isGroundEntry: options.isGroundEntry,
      terrainEntered: options.terrainEntered,
    }),
  );
}

/** The leg blast of a conventional mine, without the roll that sets it off. */
export function applyMineDamageToBattleMech(
  options: Omit<IRunnerMineOptions, 'grid'> & { damagePerLeg: number },
): IGameState {
  return runRunnerMines(options, (host) =>
    blastMechLegs(host, options.unitId, options.damagePerLeg),
  );
}
