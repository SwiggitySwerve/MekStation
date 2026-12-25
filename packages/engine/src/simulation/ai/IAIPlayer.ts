/**
 * IAIPlayer — pluggable AI interface for the simulation runner.
 *
 * Per `add-encounter-swarm-harness` design D3: the interface is method-shaped
 * (four decision methods) rather than strategy-composition shaped. Future AI
 * implementations (e.g. LLM-driven) reason at the player level — full game
 * session in, single decision out. Sub-strategy composition would over-fit a
 * shape we cannot predict.
 *
 * Internal `AttackAI` / `MoveAI` / `RetreatAI` types intentionally do NOT
 * leak through this surface. All inputs/outputs are typed via public shared
 * interfaces.
 */

import type {
  IEnvironmentalConditions,
  IHexGrid,
  IMovementCapability,
} from '@/types/gameplay';
import type { ICombatLog } from '@/types/gameplay/GameSessionStateTypes';
import type { CriticalSlotManifest } from '@/utils/gameplay/criticalHitResolution';
import type { IMovementCostContext } from '@/utils/gameplay/movement/costContext';
import type {
  PhysicalOrderLimb,
  PhysicalAttackType,
} from '@/utils/gameplay/physicalAttacks';

import type { SeededRandom } from '../core/SeededRandom';
import type { IAILanceContext } from './AILancePlanner';
import type {
  IAttackEvent,
  IMovementEvent,
  IPhysicalAttackEvent,
  IRetreatEvent,
} from './AIPlayerEvents';
import type { IAIAdvancedContext } from './BotPlayerMovementDecision';
import type { IAIUnitState, IBotBehavior, IWeapon } from './types';

export type { IAIUnitState, IBotBehavior };
export type { IAILanceContext } from './AILancePlanner';
export type { IAIAdvancedContext } from './BotPlayerMovementDecision';
export type { IMovementCostContext } from '@/utils/gameplay/movement/costContext';
export type {
  IAttackEvent,
  IMovementEvent,
  IPhysicalAttackEvent,
  IRetreatEvent,
} from './AIPlayerEvents';

/** One way to attack hand to hand; no limb for a charge and the like. */
export interface IPhysicalAttackOrder {
  readonly attackType: PhysicalAttackType;
  readonly limb?: PhysicalOrderLimb;
  /** Swing with both hands (Zweihander). */
  readonly twoHandedZweihander?: boolean;
}

export interface IPhysicalAttackChoice {
  readonly attackerTonnage?: number;
  readonly pilotingSkill?: number;
  /** Only these attacks are open now; absent for a kick or a punch. */
  readonly attackTypes?: readonly PhysicalAttackType[];
  /** The hand weapons the attacker holds, offered beside a kick and a punch. */
  readonly weapons?: readonly PhysicalAttackType[];
  /**
   * The weapons the attacker has yet to fire this turn. A charge or a jump
   * attack gives them up, so the computer makes one only when it is worth more.
   */
  readonly shootingStillAhead?: readonly IWeapon[];
  /** Target weights, which set what a charge does to the one who makes it. */
  readonly targetTonnages?: ReadonlyMap<string, number>;
  /** The attacker's quirks: reinforced legs halve a jump attack's own damage. */
  readonly attackerQuirks?: readonly string[];
  /** The attacker's critical slots, which tell the size of a vibroblade. */
  readonly criticalSlots?: CriticalSlotManifest;
  /**
   * The number this attack needs to hit, or null when the rules refuse it.
   * Each caller answers with the check that also guards its declaration.
   */
  readonly toHitFor?: (
    targetId: string,
    order: IPhysicalAttackOrder,
  ) => number | null;
}

/** What the decision to withdraw reads of a unit besides the battle's state. */
export type IRetreatCandidate = Pick<
  IAIUnitState,
  'destroyed' | 'isRetreating' | 'position' | 'unitId'
>;

/**
 * The four-method decision surface every AI player must implement.
 * `BotPlayer` is the production implementation; `StandStillAIPlayer` is the
 * test stub. Phase 7 will add an LLM-driven implementation.
 */
export interface IAIPlayer {
  /**
   * Evaluate whether `unit` should begin retreating. Called for each unit
   * before it moves and before it fires. Returns a `RetreatTriggered` event (which the
   * caller appends to the session so subsequent phases see `isRetreating`),
   * or `null` if no retreat is warranted.
   */
  evaluateRetreat(
    unit: IRetreatCandidate,
    log: Pick<ICombatLog, 'config' | 'currentState'>,
  ): IRetreatEvent | null;

  /**
   * Choose a movement destination for `unit`. Returns a `MovementDeclared`
   * event the caller applies to simulation state, or `null` to stand still.
   *
   * Every other unit in `allUnits` is scored as an opponent, so pass only the
   * enemies this side can see.
   *
   * Positional optional parameters mirror `BotPlayer.playMovementPhase` so
   * wrappers (such as `SideKeyedAIPlayer`) and custom `IAIPlayer`
   * implementations can forward or consume `allUnits`, `lanceContext`,
   * `advancedContext`, and `movementContext` (environmental conditions,
   * optional rules, pilot abilities) polymorphically.
   */
  playMovementPhase(
    unit: IAIUnitState,
    grid: IHexGrid,
    capability: IMovementCapability,
    allUnits?: readonly IAIUnitState[],
    lanceContext?: IAILanceContext,
    advancedContext?: IAIAdvancedContext,
    movementContext?: IMovementCostContext,
  ): IMovementEvent | null;

  /**
   * Choose a ranged-attack target and weapon set for `attacker`.
   * Returns an `AttackDeclared` event the caller routes through the combat
   * resolver, or `null` if no attack is declared.
   *
   * Positional optional parameters mirror `BotPlayer.playAttackPhase` so
   * callers and wrappers can forward `lanceContext` and `grid` (for
   * represented underwater/torpedo checks) polymorphically.
   */
  playAttackPhase(
    attacker: IAIUnitState,
    allUnits: readonly IAIUnitState[],
    lanceContext?: IAILanceContext,
    grid?: IHexGrid,
  ): IAttackEvent | null;

  /**
   * Choose a physical-attack target for `attacker` (punch / kick / charge).
   * `options.toHitFor` keeps the choice to attacks the rules accept.
   * Returns a `PhysicalAttackDeclared` event or `null`.
   */
  playPhysicalAttackPhase(
    attacker: IAIUnitState,
    targets: readonly IAIUnitState[],
    options?: IPhysicalAttackChoice,
  ): IPhysicalAttackEvent | null;

  /**
   * What `attack` is expected to do, and the weapons this player's heat allows,
   * best first to keep. Both weigh a shot at a building against the volley
   * (`engine/aiShelterFire.ts`); a player without them never takes one.
   */
  volleyWorth?(
    attacker: IAIUnitState,
    targets: readonly IAIUnitState[],
    attack: IAttackEvent,
    grid?: IHexGrid,
  ): number;
  withinHeat?(
    attacker: IAIUnitState,
    weapons: readonly IWeapon[],
  ): readonly IWeapon[];
}

/**
 * Factory signature used by `SimulationRunner` to create one `IAIPlayer`
 * per run. Receives the per-run `SeededRandom` and the selected behavior
 * preset so the factory can thread both into the concrete implementation.
 */
export type AIPlayerFactory = (
  random: SeededRandom,
  behavior: IBotBehavior,
) => IAIPlayer;

/**
 * Build the optional 7th positional `movementContext` argument for
 * `IAIPlayer.playMovementPhase` from active environmental conditions,
 * non-empty optional rules, and non-empty pilot abilities. Returns `undefined`
 * when none are present so callers preserve the exact 3-argument default call
 * shape.
 */
function buildAIMovementContext(options: {
  readonly environmentalConditions?: IEnvironmentalConditions;
  readonly optionalRules?: readonly string[];
  readonly pilotAbilities?: readonly string[];
}): IMovementCostContext | undefined {
  const { environmentalConditions, optionalRules, pilotAbilities } = options;
  const hasOptionalRules =
    optionalRules !== undefined && optionalRules.length > 0;
  const hasPilotAbilities =
    pilotAbilities !== undefined && pilotAbilities.length > 0;
  if (
    environmentalConditions === undefined &&
    !hasOptionalRules &&
    !hasPilotAbilities
  ) {
    return undefined;
  }
  return {
    ...(environmentalConditions !== undefined
      ? { environmentalConditions }
      : {}),
    ...(hasOptionalRules ? { optionalRules } : {}),
    ...(hasPilotAbilities ? { pilotAbilities } : {}),
  };
}

/**
 * Every battle path asks for a move here. `opponents` are the enemies the
 * mover's side can see; an empty list means none is in sight. One that cannot
 * be targeted, such as a squad on a 'Mech's back (`nativeDamageTarget.ts`),
 * is not handed on: the computer neither approaches, faces nor flees it.
 */
export function requestAIMovement(
  player: IAIPlayer,
  unit: IAIUnitState,
  grid: IHexGrid,
  capability: IMovementCapability,
  opponents: readonly IAIUnitState[],
  options: Pick<
    IMovementCostContext,
    'environmentalConditions' | 'optionalRules'
  >,
): IMovementEvent | null {
  const context = buildAIMovementContext({
    environmentalConditions: options.environmentalConditions,
    optionalRules: options.optionalRules,
    pilotAbilities: unit.abilities,
  });
  const enemies = opponents.filter((other) => !other.nativeDamageUnavailable);
  return context
    ? player.playMovementPhase(
        unit,
        grid,
        capability,
        enemies,
        undefined,
        undefined,
        context,
      )
    : player.playMovementPhase(unit, grid, capability, enemies);
}
