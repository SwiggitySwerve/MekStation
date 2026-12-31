import type {
  IHexGrid,
  IMovementCapability,
  IUnitPosition,
} from '@/types/gameplay';
import type { ICombatLog } from '@/types/gameplay/GameSessionStateTypes';
import type { IMovementCostContext } from '@/utils/gameplay/movement/costContext';

import { GameEventType, MovementType } from '@/types/gameplay';
import { airSupportIsOver } from '@/utils/gameplay/aerospace/airSupport';
import { hexagonOf, sizeOfGrid } from '@/utils/gameplay/boardShape';
import { DEFAULT_COMPONENT_DAMAGE } from '@/utils/gameplay/componentDamage';
import { isUnitCrippled } from '@/utils/gameplay/crippledUnit';
import { hexDistance } from '@/utils/gameplay/hexMath';
import { calculateMovementHeat } from '@/utils/gameplay/movement';
import { missionExitEdge } from '@/utils/gameplay/objectives/battleMission';
import { chooseBestPhysicalAttack } from '@/utils/gameplay/physicalAttacks';
import { weaponAttackDistance } from '@/utils/gameplay/weaponAttackDistance';

import type { IAILanceContext } from './AILancePlanner';
import type {
  IAttackEvent,
  IMovementEvent,
  IPhysicalAttackEvent,
  IRetreatEvent,
} from './AIPlayerEvents';
import type {
  IAIPlayer,
  IPhysicalAttackChoice,
  IPhysicalAttackOrder,
  IRetreatCandidate,
} from './IAIPlayer';
import type { IBotBehavior, IAIUnitState, IMove, IWeapon } from './types';

import { SeededRandom } from '../core/SeededRandom';
import { chooseAim } from './AIAimedShot';
import { chooseCalledShots } from './AICalledShot';
import { ammoFeedsAt } from './AILoadedWeapon';
import { goalDistance } from './AIMissionGoal';
import { sprintWhenItCostsNothing } from './AISprint';
import { createStayDownEvent, staysDown } from './AIStayDown';
import { tagShotAt } from './AITagMarks';
import {
  type IAITierAdvancedParameters,
  type IAITierCoordinationParameters,
  type IAITierResourceParameters,
  resolveTierParameters,
} from './AITierRegistry';
import { iceCostOf, turnToWayOut, withWayOut } from './AIWayOut';
import { priceWays } from './AIWays';
import { collectWeaponModes } from './AIWeaponModeSelector';
import { applyHeatBudget, AttackAI } from './AttackAI';
import {
  holdsTorso,
  turnedAsPlanned,
  turnPlanOf,
  turnToBestVolley,
} from './AttackAI.twist';
import { selectCoordinatedTarget } from './BotPlayerAttackDecision';
import {
  buildMoveScoreContext,
  resolveAIMoveTurnOptions,
  resolveBotMovementCostContext,
  selectMovementType,
  type IAIAdvancedContext,
} from './BotPlayerMovementDecision';
import {
  applyObjectiveTargetDiscipline,
  shouldHoldObjectiveHex,
} from './BotPlayerObjectiveDecision';
import {
  damageOfOrder,
  firstLegalAttack,
  openAttacks,
  weighedAgainstShooting,
} from './BotPlayerPhysical';
import {
  expectedVolleyDamage,
  type IVolleyRules,
  planVolley,
  weaponsAgainst,
} from './BotPlayerVolley';
import { MoveAI } from './MoveAI';
import { withBackwardWalks } from './MoveAI.movement';
import { movementDeclared } from './movementDeclared';
import { heatBudgetBeforeSinks, resolveEdge } from './RetreatAI';
import { DEFAULT_BEHAVIOR } from './types';

export type { IAttackEvent } from './AIPlayerEvents';

// Per `add-ai-coordination-tactics` (A3a): the lance context type lives in
// `AILancePlanner` (it pairs with `ILanceTurnPlan`); re-export it here so
// callers of `playMovementPhase` / `playAttackPhase` can import it alongside
// `BotPlayer`.
export type { IAILanceContext } from './AILancePlanner';
export type { IAIAdvancedContext } from './BotPlayerMovementDecision';

/** Default attacker tonnage when caller doesn't supply per-unit data. */
const DEFAULT_ATTACKER_TONNAGE = 65;
/** Default piloting skill for physical-attack to-hit when not supplied. */
const DEFAULT_PILOTING_SKILL = 5;
/** Melee range in hexes — punches/kicks/charges all need adjacency. */
const MELEE_RANGE_HEXES = 1;

export class BotPlayer implements IAIPlayer {
  private readonly moveAI: MoveAI;
  private readonly attackAI: AttackAI;
  private readonly random: SeededRandom;
  private readonly behavior: IBotBehavior;
  /**
   * Resource-planning block of the bot's tier: `Green` plans nothing,
   * `Regular` only picks fire modes, `Veteran` and `Elite` use the whole block.
   */
  private readonly resource: IAITierResourceParameters;
  /** Coordination block of the bot's tier; only `Elite` uses the lance plan. */
  private readonly coordination: IAITierCoordinationParameters;
  /** Advanced-systems block of the bot's tier: jumps, ECM and vision (`Elite`). */
  private readonly advanced: IAITierAdvancedParameters;

  constructor(random: SeededRandom, behavior: IBotBehavior = DEFAULT_BEHAVIOR) {
    this.random = random;
    this.behavior = behavior;
    this.moveAI = new MoveAI(behavior);
    this.attackAI = new AttackAI();
    const tierParams = resolveTierParameters(behavior.tier);
    this.resource = tierParams.resource;
    this.coordination = tierParams.coordination;
    this.advanced = tierParams.advanced;
  }

  /**
   * The order to withdraw, once a unit is crippled (`crippledUnit.ts`). MegaMek's
   * computer player has forced withdrawal on by default and heads for the
   * nearest edge (48fcb2f64, BehaviorSettings.java:157-163,
   * ForcedWithdrawalTracker). It holds for the rest of the battle: the caller
   * adds the event to the log before the unit moves or fires. An enemy's air
   * support also leaves when it has done its part (`airSupport.ts`).
   */
  evaluateRetreat(
    unit: IRetreatCandidate,
    { config, currentState }: Pick<ICombatLog, 'config' | 'currentState'>,
  ): IRetreatEvent | null {
    if (unit.destroyed || unit.isRetreating) return null;
    if (this.behavior.retreatEdge === 'none') return null;
    const sessionUnit = currentState.units[unit.unitId];
    if (!sessionUnit) return null;
    const reason = isUnitCrippled(sessionUnit)
      ? 'crippled'
      : airSupportIsOver(config, currentState, sessionUnit)
        ? 'air_support_over'
        : undefined;
    if (!reason) return null;

    const edge =
      missionExitEdge(currentState, unit.unitId) ??
      resolveEdge(this.behavior, unit.position, hexagonOf(config.mapRadius));
    if (!edge) return null;
    return {
      type: GameEventType.RetreatTriggered,
      payload: { unitId: unit.unitId, edge, reason },
    };
  }

  /**
   * Chooses the unit's movement. With `allUnits` the moves are scored against
   * the enemies; without it, or while retreating, no scoring context is built.
   * `lanceContext` adds the lance plan (cohesion and objectives) on the tiers
   * that use it. `advancedContext` adds the electronic-warfare term of a tier
   * with advanced systems; its jump and vision terms need only `allUnits`.
   */
  playMovementPhase(
    unit: IAIUnitState,
    grid: IHexGrid,
    capability: IMovementCapability,
    allUnits?: readonly IAIUnitState[],
    lanceContext?: IAILanceContext,
    advancedContext?: IAIAdvancedContext,
    movementContext?: IMovementCostContext,
  ): IMovementEvent | null {
    const event = this.pickMove(
      unit,
      grid,
      capability,
      allUnits,
      lanceContext,
      advancedContext,
      movementContext,
    );
    const lies =
      unit.prone === true &&
      staysDown({
        unit,
        enemies: (allUnits ?? []).filter(
          (other) => !other.destroyed && other.unitId !== unit.unitId,
        ),
        grid,
        capability,
        move: event?.payload,
        rules: this.volleyRules,
        optionalRules: movementContext?.optionalRules,
      });
    return lies ? createStayDownEvent(unit) : event;
  }

  /** The move it makes, standing up for it first when it is prone. */
  private pickMove(
    mover: IAIUnitState,
    grid: IHexGrid,
    capability: IMovementCapability,
    allUnits?: readonly IAIUnitState[],
    lanceContext?: IAILanceContext,
    advancedContext?: IAIAdvancedContext,
    movementContext?: IMovementCostContext,
  ): IMovementEvent | null {
    if (mover.destroyed) {
      return null;
    }
    const unit = withWayOut(mover, grid, capability, movementContext);

    // Per `add-ai-objective-awareness` (A3b) design D3: a capture- or
    // hold-role unit already standing ON its objective hex stays planted —
    // every non-stationary move would abandon the marker and forfeit the
    // objective term. Returning `null` (no `MovementDeclared`) keeps the unit
    // on the objective so it holds control / accrues hold progress. A
    // `screen`-role unit, a `Destroy` scenario, or a non-objective-aware tier
    // never hits this branch and moves exactly as the A3a bot does.
    if (shouldHoldObjectiveHex(unit, lanceContext)) {
      return null;
    }

    const position: IUnitPosition = {
      unitId: unit.unitId,
      coord: unit.position,
      facing: unit.facing,
      prone: unit.prone === true,
    };

    // Per `add-ai-advanced-systems` (A4) design D1: the jump-tactics gate
    // needs the enemy set and the grid to call `AIJumpTactics.evaluateJump`.
    // For non-advanced tiers `selectMovementType` ignores them and keeps the
    // flat 20% jump roll. The enemy list (when known) drives the charge-
    // escape motive; an absent list resolves to an empty enemy set.
    const livingEnemiesForMovement = (allUnits ?? []).filter(
      (u) => !u.destroyed && u.unitId !== unit.unitId,
    );
    const heatBudget = heatBudgetBeforeSinks(unit, this.behavior);
    const movementType = sprintWhenItCostsNothing({
      unit,
      capability,
      rolled: selectMovementType({
        unit,
        capability,
        grid,
        enemies: livingEnemiesForMovement,
        advanced: this.advanced,
        resource: this.resource,
        random: this.random,
        heatBudget,
      }),
      enemies: livingEnemiesForMovement,
      heatBudget,
      optionalRules: movementContext?.optionalRules,
      environmentalConditions: movementContext?.environmentalConditions,
    });
    const turnOptions = resolveAIMoveTurnOptions(
      unit,
      capability,
      movementType,
    );
    const effectiveMovementContext = resolveBotMovementCostContext(
      movementType,
      capability,
      unit,
      movementContext,
    );
    const moveInputs = [
      position,
      movementType,
      capability,
      effectiveMovementContext,
      turnOptions,
      unit.heat,
    ] as const;
    const movesOn = (board: IHexGrid): readonly IMove[] =>
      withBackwardWalks(
        this.moveAI.getValidMoves(board, ...moveInputs),
        board,
        ...moveInputs,
      );

    const ownMoves = movesOn(grid);
    const nonStationaryMoves = priceWays(
      ownMoves.filter(
        (m: IMove) =>
          m.destination.q !== unit.position.q ||
          m.destination.r !== unit.position.r,
      ),
      unit,
      grid,
      movesOn,
      iceCostOf(
        unit,
        grid,
        capability,
        livingEnemiesForMovement,
        movementContext,
      ),
    );

    const turn = unit.isRetreating ? undefined : turnToWayOut(unit, ownMoves);
    if (nonStationaryMoves.length === 0) {
      return turn ? movementDeclared(unit, turn) : null;
    }

    // Task 7.2: build the movement scoring context when we have the
    // enemy list. `highestThreatTarget` is the enemy with the
    // highest `scoreTarget` from the ATTACKER's current position —
    // the facing bonus tries to end the move with the unit's weapons
    // bearing on that threat. An empty list means no enemy is in sight, and
    // the unit moves towards the middle of the map to look for one.
    const ctx = buildMoveScoreContext({
      unit,
      allUnits,
      grid,
      capability,
      lanceContext,
      advancedContext,
      advanced: this.advanced,
      resource: this.resource,
      ...(movementContext?.optionalRules !== undefined
        ? { optionalRules: movementContext.optionalRules }
        : {}),
    });

    const selectedMove = this.moveAI.selectMove(
      nonStationaryMoves,
      this.random,
      sizeOfGrid(grid),
      unit,
      ctx,
    );
    if (!selectedMove) {
      return null;
    }
    // Where the mission wants it already, and every way leads further off. On
    // the way round ice it may have to go further off first.
    const { missionGoal } = unit;
    if (
      missionGoal &&
      !unit.isRetreating &&
      (selectedMove.wayCost ?? 0) >= 0 &&
      goalDistance(missionGoal, unit.position) <
        goalDistance(missionGoal, selectedMove.destination)
    ) {
      return turn ? movementDeclared(unit, turn) : null;
    }

    return movementDeclared(unit, selectedMove);
  }

  /**
   * Per `add-ai-coordination-tactics` (A3a) design D2: an optional
   * `lanceContext` threads the focus-fire assignment into the unit's attack
   * decision. When supplied AND the bot's tier enables lance coordination,
   * the unit's target selection is biased toward its assigned target so the
   * lance concentrates fire. The assignment is a bias, not a mandate — when
   * the assigned target is out of the unit's weapons' arc or range, the unit
   * falls back to its own threat-scored pick and no error is raised.
   */
  playAttackPhase(
    attacker: IAIUnitState,
    allUnits: readonly IAIUnitState[],
    lanceContext?: IAILanceContext,
    grid?: IHexGrid,
  ): IAttackEvent | null {
    // A unit that sprinted has no weapon attack (`movement/sprint.ts`).
    if (attacker.destroyed || attacker.movementType === MovementType.Sprint) {
      return null;
    }

    const validTargets = this.attackAI.getValidTargets(attacker, allUnits);
    if (validTargets.length === 0) {
      return null;
    }

    // Per `add-ai-objective-awareness` (A3b) design D4: objective-aware
    // target discipline. When the unit holds a `capture` or `hold` objective
    // role, narrow the valid-target set to enemies it can engage WITHOUT
    // leaving its objective hex — enemies within weapon range of the marker.
    // The unit fires from the objective rather than chasing an enemy off it.
    // When no enemy is in-discipline the bias falls through to the full set
    // (a bounded bias, not a hard mandate — design D4 risk note). A
    // `screen`-role unit, a `Destroy` scenario, or a non-objective-aware
    // tier leaves `disciplinedTargets` equal to `validTargets`.
    const disciplinedTargets = applyObjectiveTargetDiscipline(
      attacker,
      validTargets,
      lanceContext,
    );

    // Per `improve-bot-basic-combat-competence` task 2.5: pass attacker
    // so the threat-scored selector picks the most threatening target
    // instead of a uniform-random pick. Per `add-ai-resource-planning`
    // (A2): the tier's resource block is threaded so the crit-seeking term
    // applies — inert for `Green`/`Regular`, active for `Veteran`/`Elite`.
    //
    // Per `add-ai-coordination-tactics` (A3a) design D2: when a lance plan
    // is supplied and the tier enables coordination, the unit's assigned
    // focus-fire target overrides the self-scored pick — but only when the
    // assigned target is reachable (in a valid target set and with at least
    // one weapon in arc/range). Otherwise the unit falls back cleanly.
    //
    // The coordinated pick and the self-scored pick both run over the
    // objective-disciplined set so an objective-role unit still concentrates
    // fire with the lance, but only on an in-discipline target.
    // Per `add-bot-retreat-behavior` § 6.2: retreating units do NOT torso
    // twist. Suppressing both `torsoTwist` and `secondaryFacing` forces
    // weapon arc resolution to key off the unit's primary facing — backward
    // shots are excluded automatically, while rear-mounted weapons still fire
    // to cover the escape vector. Non-retreating units pass through unchanged,
    // and so does a retreating vehicle: its turret still covers the rear.
    const held = holdsTorso(attacker);
    const arcAttacker: IAIUnitState = held
      ? { ...attacker, torsoTwist: undefined, secondaryFacing: undefined }
      : attacker;

    // Turn the torso to where the volley is worth the most. Looking at the
    // other facings must not use up a draw, so each look gets its own dice.
    const aimed = held
      ? arcAttacker
      : turnToBestVolley(arcAttacker, (turned) => {
          const target = this.chooseTarget(
            turned,
            disciplinedTargets,
            new SeededRandom(0),
            lanceContext,
            grid,
          );
          return target
            ? expectedVolleyDamage(
                turned,
                target,
                planVolley(turned, target, this.volleyRules, grid).weapons,
                grid,
              )
            : 0;
        });

    const target =
      this.chooseTarget(
        aimed,
        disciplinedTargets,
        this.random,
        lanceContext,
        grid,
      ) ??
      // Its guns reach nobody; its TAG may.
      disciplinedTargets.find((enemy) => tagShotAt(aimed, enemy, grid));
    if (!target) {
      return null;
    }
    const tag = tagShotAt(aimed, target, grid);
    const { planned, weapons: volley } = planVolley(
      aimed,
      target,
      this.volleyRules,
      grid,
    );
    if (volley.length === 0 && !tag) {
      return null;
    }

    // Record the selected firing mode for every multi-mode weapon that
    // survived the trim. Single-mode fire lists carry no `weaponModes` map
    // (pre-A2 shape) — see `collectWeaponModes`.
    const weapons = [...volley, ...(tag ? [tag] : [])].map((w) => w.id);
    const weaponModes = collectWeaponModes(planned, weapons);
    const indirect = attacker.sightByTarget?.get(target.unitId)?.indirect;
    const indirectWeaponIds = indirect?.size
      ? weapons.filter((id) => indirect.has(id))
      : undefined;
    const ammoFeeds = ammoFeedsAt(
      aimed,
      target,
      volley,
      weaponAttackDistance(aimed, target),
    );
    const shot = { attacker: aimed, target, volley, weaponModes, grid };
    const aim = chooseAim(shot);
    // A volley with a point to aim at calls no shot (Princess.java:1933-1936).
    const calledShots = aim ? undefined : chooseCalledShots(shot);

    return {
      type: GameEventType.AttackDeclared,
      payload: {
        attackerId: attacker.unitId,
        targetId: target.unitId,
        weapons,
        ...(indirectWeaponIds?.length ? { indirectWeaponIds } : {}),
        ...(weaponModes ? { weaponModes } : {}),
        ...(aim?.location
          ? { aimedLocations: { [target.unitId]: aim.location } }
          : {}),
        ...(calledShots ? { calledShots } : {}),
        ...(ammoFeeds.length ? { ammoFeeds } : {}),
        ...turnPlanOf(arcAttacker, aimed),
      },
    };
  }

  /** What `attack` is expected to do, to compare it with another use of the guns. */
  volleyWorth(
    attacker: IAIUnitState,
    targets: readonly IAIUnitState[],
    attack: IAttackEvent,
    grid?: IHexGrid,
  ): number {
    const { targetId, weapons } = attack.payload;
    const target = targets.find(({ unitId }) => unitId === targetId);
    if (!target) return 0;
    const aimed = turnedAsPlanned(attacker, attack.payload);
    return expectedVolleyDamage(
      aimed,
      target,
      weaponsAgainst(aimed, target).filter(({ id }) => weapons.includes(id)),
      grid,
    );
  }

  /** The weapons, best first to keep, that this behavior's heat allows. */
  withinHeat(
    attacker: IAIUnitState,
    weapons: readonly IWeapon[],
  ): readonly IWeapon[] {
    return applyHeatBudget(
      weapons,
      attacker.heat,
      calculateMovementHeat(attacker.movementType, attacker.hexesMoved),
      heatBudgetBeforeSinks(attacker, this.behavior),
    );
  }

  private get volleyRules(): IVolleyRules {
    const { attackAI, behavior, resource } = this;
    return { attackAI, behavior, resource };
  }

  /** The assigned lance target when it can be engaged, else the best scored. */
  private chooseTarget(
    attacker: IAIUnitState,
    targets: readonly IAIUnitState[],
    random: SeededRandom,
    lanceContext?: IAILanceContext,
    grid?: IHexGrid,
  ): IAIUnitState | null {
    return (
      selectCoordinatedTarget({
        coordination: this.coordination,
        attacker,
        validTargets: targets,
        lanceContext,
        ...(grid !== undefined ? { grid } : {}),
      }) ??
      this.attackAI.selectTarget(targets, random, attacker, this.resource, {
        enforceWeaponPlanningLegality: true,
        ...(grid !== undefined ? { grid } : {}),
      })
    );
  }

  /**
   * Per `wire-bot-ai-helpers-and-capstone`: pick the best physical attack
   * for `attacker` against an in-melee-range target. Returns null when:
   *
   *   - attacker is destroyed
   *   - no targets exist
   *   - no living target is within melee range (≤ 1 hex)
   *   - `options.toHitFor` refuses every attack on every one of them
   *
   * `attackerTonnage`/`pilotingSkill` default to the SimulationRunner
   * stand-ins when the caller doesn't have per-unit catalog data.
   * Caller takes the returned declaration and routes it through
   * `declarePhysicalAttack` to emit the canonical session event.
   */
  playPhysicalAttackPhase(
    attacker: IAIUnitState,
    targets: readonly IAIUnitState[],
    options: IPhysicalAttackChoice = {},
  ): IPhysicalAttackEvent | null {
    if (attacker.destroyed) return null;
    if (targets.length === 0) return null;

    const meleeTargets = targets.filter((target) => {
      if (target.destroyed) return false;
      if (target.unitId === attacker.unitId) return false;
      return (
        hexDistance(attacker.position, target.position) <= MELEE_RANGE_HEXES
      );
    });

    if (meleeTargets.length === 0) return null;

    // Pick the most threatening adjacent target via the same scorer
    // used for ranged combat.
    const target = this.attackAI.selectTarget(
      meleeTargets,
      this.random,
      attacker,
    );
    if (!target) return null;

    const tonnage = options.attackerTonnage ?? DEFAULT_ATTACKER_TONNAGE;
    const piloting = options.pilotingSkill ?? DEFAULT_PILOTING_SKILL;

    const bestAttack = chooseBestPhysicalAttack(
      tonnage,
      piloting,
      DEFAULT_COMPONENT_DAMAGE,
      {
        attackerProne: false,
        heat: attacker.heat,
        weaponsFiredFromLeftArm: [],
        weaponsFiredFromRightArm: [],
      },
    );

    if (!bestAttack) return null;

    const { abilities } = attacker;
    const damage = (order: IPhysicalAttackOrder) =>
      damageOfOrder(order, options, tonnage, piloting, abilities);
    const attack = firstLegalAttack(
      target,
      meleeTargets,
      openAttacks(bestAttack, options, damage, abilities),
      weighedAgainstShooting(attacker, targets, options, tonnage),
      damage,
    );
    if (!attack) return null;

    return {
      type: GameEventType.PhysicalAttackDeclared,
      payload: {
        attackerId: attacker.unitId,
        targetId: attack.target.unitId,
        ...attack.order,
      },
    };
  }
}

// JUMP_TACTICS_THRESHOLD (BotPlayerMovementDecision.ts) is one level of
// elevation gain, so a jump over open ground that scores 0 is never chosen.
