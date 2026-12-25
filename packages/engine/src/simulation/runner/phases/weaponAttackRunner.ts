import type { CriticalSlotManifest } from '@/utils/gameplay/criticalHitResolution/types';

import {
  GamePhase,
  type IEnvironmentalConditions,
  type IGameEvent,
  type IGameState,
  type IHexGrid,
  type IMovementCapability,
} from '@/types/gameplay';
import {
  afterStrikes,
  fireChoice,
  throughFlight,
  withPlacesOf,
} from '@/utils/gameplay/aerospace/flightAttack';

import type { IAIPlayer } from '../../ai/IAIPlayer';
import type { IWeapon } from '../../ai/types';
import type { SeededRandom } from '../../core/SeededRandom';
import type { InvariantRunner } from '../../invariants/InvariantRunner';
import type { IViolation } from '../../invariants/types';

import { homingGunsLast } from '../../ai/AITagMarks';
import { recordedOpening, toAIUnitState } from '../SimulationRunnerSupport';
import { applyRunnerImplantReactions } from './implantReactions';
import {
  declareRunnerPhysicalAttack,
  type IRunnerPhysicalDeclaration,
  resolveRunnerPhysicalAttack,
} from './physicalAttackTurn';
import { applyRunnerSwarmDamage, dropRunnerRiders } from './swarmTurn';
import { createD6Roller, resetPhaseDamage } from './utils';
import { assignRunnerAMS } from './weaponAttackAMS';
import {
  declareRunnerArtillery,
  declareRunnerBombing,
  resolveRunnerArtillery,
} from './weaponAttackArtillery';
import { clearRunnerJams } from './weaponAttackJams';
import { createWeaponAttackManifestResolver } from './weaponAttackManifest';
import {
  type IDeclaredWeaponShot,
  resolveDeclaredWeaponShot,
} from './weaponAttackShots';
import { declareWeaponAttacksForUnit } from './weaponAttackUnit';

/** Runs a melee step whose events belong to the weapon phase. */
function inWeaponPhase<Result>(
  events: IGameEvent[],
  step: () => Result,
): Result {
  const start = events.length;
  const result = step();
  for (const [index, event] of events.slice(start).entries()) {
    events[start + index] = { ...event, phase: GamePhase.WeaponAttack };
  }
  return result;
}

export function runAttackPhase(options: {
  state: IGameState;
  botPlayer: IAIPlayer;
  /**
   * The encounter hex grid. The weapon-attack phase reads the target hex's
   * terrain to derive partial cover. Optional: when absent (no board loaded)
   * no target is treated as in partial cover. The runner currently builds an
   * all-clear grid, so partial cover stays inert until varied terrain lands.
   */
  grid?: IHexGrid;
  invariantRunner: InvariantRunner;
  violations: IViolation[];
  events: IGameEvent[];
  gameId: string;
  random: SeededRandom;
  /**
   * Per `add-combat-fidelity-suite` Phase 1: per-unit hydrated weapon
   * list, keyed by runner unit id. Threaded into `toAIUnitState` so the
   * AI sees real catalog loadouts (Atlas -> 4x ML + AC/20 + LRM-20 +
   * SRM-6) rather than the synthetic single-medium-laser fallback.
   *
   * Per Phase 2 (this change): the runner now drives the per-mount
   * fire loop directly off `aiUnit.weapons`, so the same map flows
   * end-to-end into damage resolution. Each weapon mount produces a
   * paired `AttackDeclared` / `AttackResolved` event (and damage chain
   * on hit) per turn.
   */
  weaponsByUnit?: ReadonlyMap<string, readonly IWeapon[]>;
  /** Tells which riders fly when a flyer falls. */
  movementCapabilitiesByUnit?: ReadonlyMap<string, IMovementCapability>;
  /**
   * Per `add-combat-fidelity-suite` Phase 3: per-unit critical-slot
   * manifest, keyed by runner unit id. The runner persists post-crit
   * manifests across phase calls so subsequent shots see destroyed
   * slots and the slot-selection roll never re-rolls a
   * already-destroyed slot. When omitted (legacy callers) the runner
   * builds a default manifest per target on first crit.
   *
   * Mutated in place; the caller's `Map` instance is updated with the
   * post-resolution manifest after every shot. Callers that need
   * read-only invariants should pass a copy.
   */
  manifestsByUnit?: Map<string, CriticalSlotManifest>;
  environmentalConditions?: IEnvironmentalConditions;
  optionalRules?: readonly string[];
}): IGameState {
  const {
    botPlayer,
    events,
    gameId,
    grid,
    invariantRunner,
    random,
    state,
    violations,
    weaponsByUnit,
    movementCapabilitiesByUnit,
    manifestsByUnit,
    environmentalConditions,
    optionalRules,
  } = options;
  let currentState = {
    ...resetPhaseDamage(state),
    phase: GamePhase.WeaponAttack,
  };
  violations.push(...invariantRunner.runAll(currentState));

  const from = events.length;
  const getOrSeedManifest = createWeaponAttackManifestResolver(manifestsByUnit);
  const d6Roller = createD6Roller(random);

  // Every unit declares on the undamaged board, then all the fire resolves in
  // the order declared, as in a player's battle (TWPhaseEndManager.java:193-199).
  const shots: IDeclaredWeaponShot[] = [];
  const antiMek: IRunnerPhysicalDeclaration[] = [];
  const antiMekOptions = (unitId: string) => ({
    currentState,
    unitId,
    botPlayer,
    events,
    gameId,
    random,
    d6Roller,
    grid,
    optionalRules,
    manifestsByUnit,
    environmentalConditions,
  });
  const opening = recordedOpening(events);
  for (const unitId of homingGunsLast(
    Object.keys(currentState.units),
    (id) => currentState.units[id],
  )) {
    // Bombs are the only fire of an aircraft that drops any.
    const bombing = declareRunnerBombing(currentState, options, unitId);
    if (bombing !== currentState) {
      currentState = bombing;
      continue;
    }
    // An aircraft fires, and is fired at, where it passes.
    const { state: shown, mayTarget } = fireChoice(currentState, unitId);
    const allAIUnits = Object.values(shown.units)
      .filter(({ id }) => id === unitId || mayTarget(id))
      .map((unit) => toAIUnitState(unit, weaponsByUnit?.get(unit.id), opening));
    const declared = declareWeaponAttacksForUnit({
      currentState: shown,
      unitId,
      botPlayer,
      allAIUnits,
      events,
      gameId,
      d6Roller,
      grid,
      weaponsByUnit,
      manifestsByUnit,
      getOrSeedManifest,
      environmentalConditions,
      optionalRules,
    });
    currentState = withPlacesOf(currentState, declared.state);
    // An anti-'Mech order or a shot at a building is the unit's only one.
    if (!declared.antiMek && !declared.shelled)
      currentState = declareRunnerArtillery(currentState, options, unitId);
    shots.push(...declared.shots);
    if (declared.antiMek) {
      const orders = inWeaponPhase(events, () =>
        declareRunnerPhysicalAttack({
          ...antiMekOptions(unitId),
          antiMek: declared.antiMek,
        }),
      );
      antiMek.push(...orders);
    }
  }
  // Legs, fire, the squads already attached, then those that attach or let go,
  // as in `resolveWeaponPhaseAttacks`.
  const resolveOrders = (legs: boolean) => {
    for (const order of antiMek) {
      if ((order.selection.attackType === 'leg-attack') !== legs) continue;
      currentState = inWeaponPhase(events, () =>
        resolveRunnerPhysicalAttack(antiMekOptions(order.unitId), order),
      ).state;
    }
  };
  resolveOrders(true);
  const swarmContext = {
    events,
    gameId,
    grid,
    manifestsByUnit,
    optionalRules,
    environmentalConditions,
  };
  currentState = clearRunnerJams(currentState, events, gameId, d6Roller);
  const beforeFire = { currentState, events: [...events] };
  currentState = assignRunnerAMS(currentState, shots).reduce(
    (board, shot) =>
      throughFlight(board, shot.attackerId, shot.targetId, (shown) =>
        resolveDeclaredWeaponShot(shown, shot),
      ),
    currentState,
  );
  currentState = resolveRunnerArtillery(currentState, options, d6Roller);
  currentState = {
    ...currentState,
    units: afterStrikes(currentState.units, shots),
  };
  currentState = dropRunnerRiders(
    beforeFire,
    currentState,
    swarmContext,
    d6Roller,
    movementCapabilitiesByUnit,
  );
  currentState = applyRunnerSwarmDamage(
    currentState,
    swarmContext,
    d6Roller,
    movementCapabilitiesByUnit,
  );
  resolveOrders(false);
  currentState = applyRunnerImplantReactions(
    currentState,
    swarmContext,
    from,
    d6Roller,
  );

  violations.push(...invariantRunner.runAll(currentState));
  return currentState;
}
