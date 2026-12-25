import type { CriticalSlotManifest } from '@/utils/gameplay/criticalHitResolution';

import {
  GameEventType,
  GamePhase,
  type IEnvironmentalConditions,
  type IGameEvent,
  type IGameState,
  type IHexGrid,
  type IMovementCapability,
  type IPhysicalAttackDeclaredPayload,
} from '@/types/gameplay';
import { followSwarmHosts } from '@/utils/gameplay/battlearmor/swarmState';
import {
  BASE_ALLOWED_PHYSICAL_ATTACKS,
  getAllowedPhysicalAttackCount,
  type PhysicalAttackType,
} from '@/utils/gameplay/physicalAttacks';
import { withDeclaredMovementAttack } from '@/utils/gameplay/physicalAttacks/chargeAndFire';
import { hasEarlyAttackInReach } from '@/utils/gameplay/physicalTiming';
import { unitAbilityIds } from '@/utils/gameplay/spaModifiers/canonicalize';
import { applyTerrainOverridesToGrid } from '@/utils/gameplay/terrainState';
import { entryAt } from '@/utils/indexed';

import type { IAIPlayer } from '../../ai/IAIPlayer';
import type { IWeapon } from '../../ai/types';
import type { SeededRandom } from '../../core/SeededRandom';
import type { InvariantRunner } from '../../invariants/InvariantRunner';
import type { IViolation } from '../../invariants/types';

import { applyRunnerImplantReactions } from './implantReactions';
import { physicalAttackEnemyUnits } from './physicalAttackSelection';
import {
  buildingStrikers,
  resolveRunnerBuildingStrikes,
} from './physicalAttackStrikes';
import {
  declareRunnerPhysicalAttack,
  type IRunnerPhysicalDeclaration,
  resolveRunnerChainWhipHolds,
  resolveRunnerPhysicalAttack,
} from './physicalAttackTurn';
import { runPSRPhase } from './postCombatPsr';
import { runnerTurnOrder } from './turnOrder';
import { createD6Roller, resetPhaseDamage } from './utils';
import { queuePhaseDamagePSRs } from './weaponAttackHitResolution.helpers';

export function runPhysicalAttackPhase(options: {
  state: IGameState;
  botPlayer?: IAIPlayer;
  invariantRunner: InvariantRunner;
  violations: IViolation[];
  events: IGameEvent[];
  gameId: string;
  random: SeededRandom;
  grid?: IHexGrid;
  movementCapabilitiesByUnit?: ReadonlyMap<string, IMovementCapability>;
  optionalRules?: readonly string[];
  manifestsByUnit?: Map<string, CriticalSlotManifest>;
  environmentalConditions?: IEnvironmentalConditions;
  early?: boolean;
  weaponsByUnit?: ReadonlyMap<string, readonly IWeapon[]>;
}): IGameState {
  const {
    botPlayer,
    events,
    gameId,
    grid,
    invariantRunner,
    manifestsByUnit,
    movementCapabilitiesByUnit,
    optionalRules,
    random,
    state,
    violations,
  } = options;
  let currentState = {
    ...resetPhaseDamage(state),
    phase: GamePhase.PhysicalAttack,
  };
  let physicalGrid = grid;
  violations.push(...invariantRunner.runAll(currentState));
  const from = events.length;

  const d6Roller = createD6Roller(random);
  const turnOptions = (unitId: string) => ({
    currentState,
    unitId,
    botPlayer,
    events,
    gameId,
    random,
    d6Roller,
    grid: physicalGrid,
    movementCapabilitiesByUnit,
    optionalRules,
    manifestsByUnit,
    environmentalConditions: options.environmentalConditions,
    early: options.early,
    weaponsByUnit: options.weaponsByUnit,
  });

  // Declare in turn order, then resolve in that order, so a unit an earlier
  // blow destroys or drops still strikes (TWGameManager.java:12233-12240).
  const declarations: IRunnerPhysicalDeclaration[] = [];
  const declare = (
    unitId: string,
    attackTypes?: readonly PhysicalAttackType[],
  ) => {
    const blows = declareRunnerPhysicalAttack({
      ...turnOptions(unitId),
      attackTypes,
    });
    declarations.push(...blows);
    const [declaration] = blows;
    if (declaration) {
      // It now counts for the weapon phase, which follows the early window.
      const attacker = entryAt(currentState.units, unitId);
      const marked = withDeclaredMovementAttack(
        attacker,
        declaration.selection.attackType,
      );
      currentState = {
        ...currentState,
        units: { ...currentState.units, [unitId]: marked },
      };
    }
    return declaration;
  };
  // An attack declared before shooting is the turn's one melee.
  const struck = new Set([
    ...buildingStrikers(events, currentState.turn),
    ...events.flatMap((event) =>
      event.turn === currentState.turn &&
      event.type === GameEventType.PhysicalAttackDeclared
        ? [(event.payload as IPhysicalAttackDeclaredPayload).attackerId]
        : [],
    ),
  ]);
  const actors = Object.values(currentState.units).filter((unit) =>
    options.early
      ? hasEarlyAttackInReach(currentState, unit)
      : !struck.has(unit.id) &&
        physicalAttackEnemyUnits(currentState, unit).length > 0,
  );
  for (const unitId of runnerTurnOrder(currentState, actors)) {
    // A swarmed 'Mech brushes the squad off before anything else.
    const brushOff =
      entryAt(currentState.units, unitId).swarmedByUnitId === undefined
        ? undefined
        : declare(unitId, ['brush-off']);
    const first = brushOff ?? declare(unitId);
    // A Melee Master's second blow is the other of a kick and a punch, as in
    // `runInteractiveSessionPhysicalAI`.
    if (
      first &&
      !options.early &&
      getAllowedPhysicalAttackCount(
        unitAbilityIds(entryAt(currentState.units, unitId)),
      ) > BASE_ALLOWED_PHYSICAL_ATTACKS
    ) {
      declare(unitId, [
        first.selection.attackType === 'punch' ? 'kick' : 'punch',
      ]);
    }
  }
  if (!options.early) {
    currentState = resolveRunnerBuildingStrikes(
      currentState,
      { ...options, grid: physicalGrid },
      d6Roller,
    );
    if (physicalGrid)
      applyTerrainOverridesToGrid(physicalGrid, currentState.terrainOverrides);
  }
  for (const declaration of declarations) {
    const resolved = resolveRunnerPhysicalAttack(
      turnOptions(declaration.unitId),
      declaration,
    );
    currentState = followSwarmHosts(resolved.state);
    physicalGrid = resolved.grid;
  }
  if (!options.early) {
    currentState = resolveRunnerChainWhipHolds(turnOptions(''));
  }

  currentState = applyRunnerImplantReactions(
    currentState,
    { events, gameId, grid: physicalGrid, manifestsByUnit },
    from,
    d6Roller,
  );
  currentState = queuePhaseDamagePSRs(currentState);
  violations.push(...invariantRunner.runAll(currentState));
  return currentState;
}

/**
 * Charges, Death From Above and Street Fighter blows resolve before the weapon
 * phase, then the piloting checks of that window are rolled. With no such
 * attack in reach this returns the state as it was: no events and no dice.
 */
export function runEarlyPhysicalAttackPhase(
  options: Parameters<typeof runPhysicalAttackPhase>[0],
): IGameState {
  const { state } = options;
  const anyone = Object.values(state.units).some((unit) =>
    hasEarlyAttackInReach(state, unit),
  );
  if (!anyone) return state;
  return runPSRPhase({
    ...options,
    state: runPhysicalAttackPhase({ ...options, early: true }),
  });
}
