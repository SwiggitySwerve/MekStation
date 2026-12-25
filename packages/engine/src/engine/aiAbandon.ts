/**
 * Whether the computer gives up a unit of its own that withdraws and cannot
 * move: its pilot ejects (MegaMek 48fcb2f64, Princess.java:3823-3850).
 */
import type {
  IHexGrid,
  IMovementCapability,
  IUnitGameState,
} from '@/types/gameplay';
import type { ICombatLog } from '@/types/gameplay/GameSessionStateTypes';

import { heatDissipationForAI } from '@/simulation/ai/AIUnitProjection';
import { GamePhase } from '@/types/gameplay';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { DEFAULT_COMPONENT_DAMAGE } from '@/utils/gameplay/componentDamage';
import { ejectionEvents, hasEjectionSystem } from '@/utils/gameplay/ejection';
import { appendEvent } from '@/utils/gameplay/gameSession';
import { engineHitHeat } from '@/utils/gameplay/heat';
import { getHeatAdjustedMovementCapability } from '@/utils/gameplay/movement/movementCapability';
import { resolveRuntimeMovementCapability } from '@/utils/gameplay/movement/runtimeCapability';
import {
  createStuckRecoveryPSR,
  rollStuckRecoveryPSR,
} from '@/utils/gameplay/movement/stuckRecovery';
import { terrainFeaturesAt } from '@/utils/gameplay/sessionTerrain';
import { projectStandUpPsr } from '@/utils/gameplay/standUpRules';

import { canUnitAct } from './GameEngine.phaseGuards';

/** A roll this hard counts as no way to move (Princess.java:3455-3463). */
const HOPELESS_ROLL = 10;
/** The heat of a jump of one hex, and of a turn in a burning hex. */
const SHORT_JUMP_HEAT = 3;
const FIRE_HEAT = 5;

export interface IAbandonBattle {
  /** The board without the units on it. */
  readonly grid?: IHexGrid;
  readonly movementByUnit?: ReadonlyMap<string, IMovementCapability>;
}

/**
 * Whether only heat holds the unit and its sinks win (Princess.java:3345-3377).
 * Heat it can switch off, as that of stealth armor, does not count (:3387-3420).
 */
function willCool(
  unit: IUnitGameState,
  cool: IMovementCapability,
  grid: IHexGrid | undefined,
): boolean {
  if (cool.runMP < 1) return false;
  const spare = heatDissipationForAI(unit, engineHitHeat(unit));
  const inFire = terrainFeaturesAt(grid, unit.position).some(
    ({ type }) => type === TerrainType.Fire,
  );
  return (
    spare > (inFire ? FIRE_HEAT : 0) ||
    (!unit.prone && cool.jumpMP > 0 && spare > SHORT_JUMP_HEAT)
  );
}

function cannotMove(
  unit: IUnitGameState,
  raw: IMovementCapability,
  grid: IHexGrid | undefined,
  optionalRules: readonly string[] | undefined,
): boolean {
  const cool = resolveRuntimeMovementCapability(unit, raw) ?? raw;
  const capability = getHeatAdjustedMovementCapability(cool, unit.heat);
  if (capability.runMP < 1) return !willCool(unit, cool, grid);
  if (unit.prone) {
    const { impossibleReason, targetNumber = 0 } = projectStandUpPsr({
      unitState: unit,
      unitPiloting: unit.piloting ?? 5,
      movementCapability: capability,
      grid,
      optionalRules,
    });
    return impossibleReason !== undefined || targetNumber >= HOPELESS_ROLL;
  }
  return (
    unit.isStuck === true &&
    // Only the number it needs counts here; these are no dice of the battle.
    rollStuckRecoveryPSR({
      unit,
      psr: createStuckRecoveryPSR(grid, unit.id, unit),
      piloting: unit.piloting ?? 5,
      componentDamage: unit.componentDamage ?? DEFAULT_COMPONENT_DAMAGE,
      d6Roller: () => 1,
      grid,
      optionalRules,
    }).targetNumber >= HOPELESS_ROLL
  );
}

/**
 * Only a 'Mech has a seat to eject with; vehicle crews need an option. At its
 * edge too, since a unit that cannot walk does not leave by it
 * (Entity.java:11536-11543).
 */
export function abandonsUnit(
  { config, currentState }: Pick<ICombatLog, 'config' | 'currentState'>,
  unitId: string,
  { grid, movementByUnit }: IAbandonBattle,
): boolean {
  const unit = currentState.units[unitId];
  const raw = movementByUnit?.get(unitId);
  return (
    currentState.phase === GamePhase.Movement &&
    raw !== undefined &&
    unit !== undefined &&
    canUnitAct(unit) &&
    !unit.shutdown &&
    unit.pilotConscious &&
    unit.combatState === undefined &&
    (unit.isRetreating || unit.isWithdrawing) === true &&
    hasEjectionSystem(unit) &&
    cannotMove(unit, raw, grid, config.optionalRules)
  );
}

/** The log with the ejection of each of these units that the computer gives up. */
export function withAbandonedUnits<Log extends ICombatLog>(
  log: Log,
  battle: IAbandonBattle & { readonly d6Roller?: () => number },
  unitIds: readonly string[] = Object.keys(log.currentState.units),
): Log {
  return unitIds
    .filter((unitId) => abandonsUnit(log, unitId, battle))
    .reduce(
      (updated, unitId) =>
        ejectionEvents(updated, unitId, {
          reason: 'player_declared',
          d6Roller: battle.d6Roller,
        }).reduce<Log>(appendEvent, updated),
      log,
    );
}
