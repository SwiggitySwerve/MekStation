import type { CriticalSlotManifest } from '@/utils/gameplay/criticalHitResolution';

import {
  GamePhase,
  type IGameEvent,
  type IGameState,
  type IHexCoordinate,
  type IHexGrid,
} from '@/types/gameplay';
import { type D6Roller } from '@/utils/gameplay/hitLocation';
import {
  blastMechLegs,
  enterMinedHex,
  enterMinedSteps,
  type IMineHost,
} from '@/utils/gameplay/minefields/mineEntry';
import { minefieldAt } from '@/utils/gameplay/minefields/mineState';
import { appendMineEffects } from '@/utils/gameplay/minefields/sessionMines';

import { applyRunnerCombatLog } from './runnerUnitFall';

type MineBearingMovementStep = {
  readonly kind: string;
  readonly index?: number;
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

/**
 * The runner keeps its own state and event list. Mines are resolved by the
 * battle session's own host against that log, so both roll the same dice.
 */
function runRunnerMines(
  options: IRunnerMineOptions,
  run: (host: IMineHost) => void,
): IGameState {
  const { currentState, events, gameId, manifestsByUnit } = options;
  const phase = options.phase ?? GamePhase.Movement;
  const grid = options.grid ?? { config: { radius: 0 }, hexes: new Map() };
  const d6Roller = options.d6Roller ?? DEFAULT_D6_ROLLER;
  const after = applyRunnerCombatLog(
    { ...currentState, phase },
    { events, gameId, grid, manifestsByUnit },
    Object.keys(currentState.units),
    (log) =>
      appendMineEffects(log, { grid, d6Roller }, phase, run).events.slice(
        log.events.length,
      ),
  );
  return { ...after, phase: currentState.phase };
}

/** Whether the battle has a field, or a step enters a hex marked as mined. */
function meetsMines(
  state: IGameState,
  grid: IHexGrid | undefined,
  steps: readonly MineBearingMovementStep[],
): boolean {
  if (Object.keys(state.minefields ?? {}).length > 0) return true;
  if (!grid) return false;
  return steps.some(
    ({ to, terrainEntered }) =>
      to !== undefined &&
      minefieldAt(state, grid, to, { isGroundEntry: true, terrainEntered }),
  );
}

export function applyMovementMinefieldEffects(
  options: Omit<IRunnerMineOptions, 'phase'> & {
    steps: readonly MineBearingMovementStep[];
  },
): IGameState {
  // Every move comes here; a battle without mines needs no log built.
  if (!meetsMines(options.currentState, options.grid, options.steps)) {
    return options.currentState;
  }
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
  const { to, terrainEntered } = options;
  const step = { kind: 'forward', index: 0, to, terrainEntered };
  if (!meetsMines(options.currentState, options.grid, [step])) {
    return options.currentState;
  }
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
