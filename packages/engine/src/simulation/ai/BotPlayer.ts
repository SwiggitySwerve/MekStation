import type {
  IGameSession,
  IHexGrid,
  IMovementCapability,
  IUnitPosition,
} from '@/types/gameplay';
import type { IMovementCostContext } from '@/utils/gameplay/movement/costContext';

import { GameEventType, GamePhase, MovementType } from '@/types/gameplay';
import { missionExitEdge } from '@/utils/gameplay/objectives/battleMission';
import { chooseBestPhysicalAttack } from '@/utils/gameplay/physicalAttacks';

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
} from './IAIPlayer';
import type { IBotBehavior, IAIUnitState, IMove, IWeapon } from './types';

import { SeededRandom } from '../core/SeededRandom';
import { chooseAim } from './AIAimedShot';
import { chooseCalledShots } from './AICalledShot';
import { goalDistance } from './AIMissionGoal';
import { sprintWhenItCostsNothing } from './AISprint';
import { tagShotAt } from './AITagMarks';
import {
  type IAITierAdvancedParameters,
  type IAITierCoordinationParameters,
  type IAITierResourceParameters,
  resolveAdvancedParameters,
  resolveCoordinationParameters,
  resolveResourceParameters,
  resolveTierParameters,
} from './AITierRegistry';
import { collectWeaponModes } from './AIWeaponModeSelector';
import { applyHeatBudget, AttackAI } from './AttackAI';
import { turnToBestVolley } from './AttackAI.twist';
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
  computeMovementHeat,
  computeRetreatSignals,
  createVoluntaryGoProneEvent,
  VITAL_COMPONENT_TYPES,
} from './BotPlayerRetreatSignals';
import {
  expectedVolleyDamage,
  type IVolleyRules,
  planVolley,
  weaponsAgainst,
} from './BotPlayerVolley';
import { MoveAI } from './MoveAI';
import { withBackwardWalks } from './MoveAI.movement';
import { heatBudgetBeforeSinks, resolveEdge, shouldRetreat } from './RetreatAI';
import { DEFAULT_BEHAVIOR } from './types';

export type {
  IAttackEvent,
  IMovementEvent,
  IPhysicalAttackEvent,
  IRetreatEvent,
} from './AIPlayerEvents';

// Per `add-ai-coordination-tactics` (A3a): the lance context type lives in
// `AILancePlanner` (it pairs with `ILanceTurnPlan`); re-export it here so
// callers of `playMovementPhase` / `playAttackPhase` can import it alongside
// `BotPlayer`.
export type { IAILanceContext } from './AILancePlanner';
export type { IAIAdvancedContext } from './BotPlayerMovementDecision';

/** Vital component types whose destruction triggers a retreat per spec § 2. */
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
   * Per `add-ai-resource-planning` (A2): the resource-planning block resolved
   * from the bot's difficulty tier. `Green`/`Regular` (and an absent tier)
   * carry the fully-inert block so pre-A2 behavior is byte-identical;
   * `Veteran`/`Elite` carry the active block.
   */
  private readonly resource: IAITierResourceParameters;
  /**
   * Per `add-ai-coordination-tactics` (A3a): the coordination block resolved
   * from the bot's difficulty tier. `Green`/`Regular`/`Veteran` (and an
   * absent tier) carry the fully-inert block (`lanceCoordination: false`) so
   * the lance plan is never consulted and pre-A3a behavior is byte-identical;
   * `Elite` carries the active block.
   */
  private readonly coordination: IAITierCoordinationParameters;
  /**
   * Per `add-ai-advanced-systems` (A4): the advanced-systems block resolved
   * from the bot's difficulty tier. `Green`/`Regular`/`Veteran` (and an
   * absent tier) carry the fully-inert block (`advancedSystems: false`) so
   * `selectMovementType` keeps the flat-probability jump roll and pre-A4
   * behavior is byte-identical; `Elite` carries the active block.
   */
  private readonly advanced: IAITierAdvancedParameters;

  constructor(random: SeededRandom, behavior: IBotBehavior = DEFAULT_BEHAVIOR) {
    this.random = random;
    this.behavior = behavior;
    this.moveAI = new MoveAI(behavior);
    this.attackAI = new AttackAI();
    const tierParams = resolveTierParameters(behavior.tier);
    this.resource = resolveResourceParameters(tierParams);
    this.coordination = resolveCoordinationParameters(tierParams);
    this.advanced = resolveAdvancedParameters(tierParams);
  }

  /**
   * Per `wire-bot-ai-helpers-and-capstone`: detect retreat triggers for
   * `unit` based on cumulative session state. Returns a
   * `RetreatTriggered` event when both:
   *
   *   1. `shouldRetreat(behavior, ratio, hasVitalCrit)` fires, AND
   *   2. The unit is not already latched as retreating (one-way).
   *
   * `destructionRatio` = destroyed locations / total locations. Vital
   * crit is computed by scanning `session.events` for any
   * `ComponentDestroyed` payload with `componentType` ∈
   * {cockpit, engine, gyro} for this unit.
   *
   * Caller is responsible for appending the returned event to the
   * session before calling movement/attack phases — that way the
   * next call sees `isRetreating: true` on the AI unit state.
   */
  evaluateRetreat(
    unit: IAIUnitState,
    session: IGameSession,
  ): IRetreatEvent | null {
    if (unit.destroyed) return null;
    if (unit.isRetreating) return null;

    const sessionUnit = session.currentState.units[unit.unitId];
    if (!sessionUnit) return null;

    const { ratio, hasVitalCrit } = computeRetreatSignals(
      unit.unitId,
      session,
      sessionUnit.structure,
      sessionUnit.startingInternalStructure ?? {},
    );

    if (!shouldRetreat(this.behavior, ratio, hasVitalCrit)) {
      return null;
    }

    const edge =
      missionExitEdge(session.currentState, unit.unitId) ??
      resolveEdge(this.behavior, unit.position, session.config.mapRadius);
    if (!edge) return null;

    const reason = hasVitalCrit ? 'vital_crit' : 'structural_threshold';
    return {
      type: GameEventType.RetreatTriggered,
      payload: { unitId: unit.unitId, edge, reason },
    };
  }

  /**
   * Per `improve-bot-basic-combat-competence` task 7.2: pass the
   * full unit list into `playMovementPhase` so movement scoring can
   * see the enemy set (for LoS + closing-distance penalties + the
   * forward-arc bonus on the highest-threat target).
   *
   * `allUnits` is optional for backward compatibility — callers that
   * haven't migrated yet still get the pre-change behavior (uniform
   * random pick, or retreat scoring when retreating).
   *
   * Per `add-ai-coordination-tactics` (A3a) design D4: an optional
   * `lanceContext` threads the per-lance turn plan into the unit's movement
   * decision. When supplied AND the bot's tier enables lance coordination,
   * `scoreMove`'s cohesion term pulls the unit toward the lance centroid and
   * penalizes a lone advance into enemy LOS. When omitted — or when the tier
   * leaves `lanceCoordination` false — the decision is identical to the
   * pre-A3a per-unit behavior.
   *
   * Per `add-ai-advanced-systems` (A4) design D2 / D3: an optional
   * `advancedContext` threads the live electronic-warfare snapshot and the
   * moving unit's team id into the decision. When supplied AND the bot's
   * tier enables advanced systems, `scoreMove`'s ECM term avoids hostile ECM
   * bubbles and rewards covering carriers, and the vision term values
   * scouting / breaking enemy spotting (the vision context is derived from
   * `grid` + `allUnits`). When omitted — or when the tier leaves
   * `advancedSystems` false — the decision is identical to the pre-A4
   * behavior. The advisors only *read* the EW / fog state; they never modify
   * it and never touch combat resolution.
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
    if (unit.destroyed) {
      return null;
    }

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
      grid,
      position,
      movementType,
      capability,
      effectiveMovementContext,
      turnOptions,
      unit.heat,
    ] as const;
    const moves = withBackwardWalks(
      this.moveAI.getValidMoves(...moveInputs),
      ...moveInputs,
    );

    const nonStationaryMoves = moves.filter(
      (m: IMove) =>
        m.destination.q !== unit.position.q ||
        m.destination.r !== unit.position.r,
    );

    if (nonStationaryMoves.length === 0) {
      if (
        this.behavior.voluntaryGoProneWhenStationary === true &&
        unit.prone !== true
      ) {
        return createVoluntaryGoProneEvent(unit);
      }
      return null;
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
    // Per `add-ai-terrain-aware-movement` design D6: thread the real
    // movement capability so `MoveAI.selectMove` can run the
    // terrain-cost pathfinder with the unit's true MP budget rather
    // than a best-effort estimate from the move set.
    // Per `add-ai-coordination-tactics` design D3: thread the lance
    // centroid and the unit's lancemates (excluding the unit itself)
    // so `scoreMove`'s cohesion term can run. `MoveAI.enrichScoreContext`
    // attaches the tier coordination block; the term stays inert when
    // the tier disables `lanceCoordination`. Omitted entirely when no
    // lance context is supplied — the per-unit path is unchanged.
    // Per `add-ai-objective-awareness` (A3b) design D3: thread the
    // unit's objective role and target hex from the lance plan's
    // objective layer. `MoveAI.enrichScoreContext` attaches the tier
    // objective block; `scoreMove`'s objective term stays inert for a
    // `screen`-role unit or when the tier disables objective
    // awareness. Omitted entirely when the plan carries no objective
    // layer (a `Destroy` scenario or a non-objective-aware tier).
    // Per `add-ai-advanced-systems` (A4) design D1–D4: thread the
    // jump-evaluation score, the electronic-warfare context, and the
    // vision context. `MoveAI.enrichScoreContext` attaches the tier
    // advanced block; `scoreMove`'s three advanced terms stay inert
    // when the tier disables `advancedSystems`. Omitted entirely for a
    // non-advanced tier so the per-unit path is byte-identical.

    const selectedMove = this.moveAI.selectMove(
      nonStationaryMoves,
      this.random,
      unit,
      ctx,
    );
    if (!selectedMove) {
      return null;
    }
    // Where the mission wants it already, and every way leads further off.
    const { missionGoal } = unit;
    if (
      missionGoal &&
      !unit.isRetreating &&
      goalDistance(missionGoal, unit.position) <
        goalDistance(missionGoal, selectedMove.destination)
    ) {
      return null;
    }

    return {
      type: GameEventType.MovementDeclared,
      payload: {
        unitId: unit.unitId,
        from: unit.position,
        to: selectedMove.destination,
        facing: selectedMove.facing,
        movementType: selectedMove.movementType,
        ...(selectedMove.backward ? { backward: true } : {}),
        mpUsed: selectedMove.mpCost,
        heatGenerated: selectedMove.heatGenerated,
      },
    };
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
    const holdsTorso =
      attacker.isRetreating === true && attacker.combatStateKind !== 'vehicle';
    const arcAttacker: IAIUnitState = holdsTorso
      ? { ...attacker, torsoTwist: undefined, secondaryFacing: undefined }
      : attacker;

    // Turn the torso to where the volley is worth the most. Looking at the
    // other facings must not use up a draw, so each look gets its own dice.
    const aimed = holdsTorso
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
        ...(aimed.secondaryFacing !== arcAttacker.secondaryFacing
          ? { secondaryFacing: aimed.secondaryFacing }
          : {}),
        ...(aimed.frontTurretFacing !== arcAttacker.frontTurretFacing
          ? { frontTurretFacing: aimed.frontTurretFacing }
          : {}),
        ...(aimed.armsFlipped && !arcAttacker.armsFlipped
          ? { flipArms: true }
          : {}),
        ...(aimed.turnedMounts
          ? {
              turnMounts: aimed.turnedMounts.map(({ weaponId, on }) => ({
                weaponId,
                on,
              })),
            }
          : {}),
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
    const { frontTurretFacing, secondaryFacing, targetId, weapons } =
      attack.payload;
    const target = targets.find(({ unitId }) => unitId === targetId);
    if (!target) return 0;
    const aimed = {
      ...attacker,
      ...(secondaryFacing === undefined ? {} : { secondaryFacing }),
      ...(frontTurretFacing === undefined ? {} : { frontTurretFacing }),
    };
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
      computeMovementHeat(attacker.movementType, attacker.hexesMoved),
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
    // Per `add-bot-retreat-behavior` § 6.3: retreating units skip
    // physical attacks entirely. The unit is fleeing — even if a
    // melee target is adjacent, declaring a punch/kick would commit
    // the unit to face the target rather than the retreat edge,
    // contradicting the retreat vector. Skip cleanly so the phase
    // resolver continues without emitting `PhysicalAttackDeclared`.
    if (attacker.isRetreating) return null;
    if (targets.length === 0) return null;

    const meleeTargets = targets.filter((target) => {
      if (target.destroyed) return false;
      if (target.unitId === attacker.unitId) return false;
      const dq = target.position.q - attacker.position.q;
      const dr = target.position.r - attacker.position.r;
      const ds = -dq - dr;
      const distance = (Math.abs(dq) + Math.abs(dr) + Math.abs(ds)) / 2;
      return distance <= MELEE_RANGE_HEXES;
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
      {
        engineHits: 0,
        gyroHits: 0,
        sensorHits: 0,
        lifeSupport: 0,
        cockpitHit: false,
        actuators: {},
        weaponsDestroyed: [],
        heatSinksDestroyed: 0,
        jumpJetsDestroyed: 0,
      },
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

  /**
   * Per `add-ai-coordination-tactics` (A3a) design D2: resolve the unit's
   * focus-fire assignment from the lance plan, returning the assigned target
   * ONLY when the assignment can actually be honored — the tier enables
   * coordination, an assignment exists for this unit, the assigned target is
   * in the unit's valid-target set, and the unit has at least one weapon in
   * arc and range of it.
   *
   * Returns `null` in every other case so `playAttackPhase` falls back to
   * the unit's own threat-scored pick — the spec's "unreachable assignment
   * falls back cleanly" contract. Consumes no `SeededRandom`: the
   * coordinated pick is fully deterministic, and when this returns `null`
   * the fallback `selectTarget` draws exactly as the per-unit path does.
   */
  // The assignment is a bias, not a mandate (design D2): honor it only
  // when the unit can actually shoot the assigned target. `selectWeapons`
  // applies the arc + range + minRange filters — an empty result means
  // the target is out of arc/range, so we fall back to the self-scored
  // pick rather than declaring an attack with no weapons.

  /**
   * Per `add-ai-objective-awareness` (A3b) design D3: resolve the objective
   * movement fields for a unit from the lance plan's objective layer.
   *
   * Returns `{ objectiveRole, objectiveHex }` when the lance plan carries an
   * objective layer that assigns this unit a `capture` or `hold` role — the
   * fields `MoveAI.scoreMove`'s objective term consumes. Returns `{}` (no
   * fields) when there is no objective plan (a `Destroy` scenario or a
   * non-objective-aware tier), or when the unit is a `screen`-role unit with
   * no objective hex — so `scoreMove`'s objective term stays inert and the
   * unit plays pure A3a movement.
   */

  /**
   * Per `add-ai-objective-awareness` (A3b) design D3: `true` when `unit`
   * holds a `capture` or `hold` objective role AND is already standing on
   * its objective hex. Such a unit must stay planted — any move forfeits the
   * marker. `playMovementPhase` returns `null` (no movement) in that case so
   * the unit keeps control of the objective.
   *
   * Returns `false` for a `screen`-role unit, a unit off its objective hex
   * (it still needs to move toward it), a `Destroy` scenario, or a
   * non-objective-aware tier (no `objectivePlan`) — every such unit moves
   * exactly as the A3a bot does.
   */

  /**
   * Per `add-ai-objective-awareness` (A3b) design D4: objective-aware target
   * discipline. When `attacker` holds a `capture` or `hold` objective role,
   * restrict its valid-target set to enemies it can engage from its
   * objective hex — enemies within the unit's longest live-weapon range of
   * the marker. The unit fires from the objective rather than pursuing an
   * enemy off it.
   *
   * The discipline is a bounded bias, not a hard mandate (design D4 risk
   * note): when NO enemy is engageable from the objective hex the full
   * `validTargets` set is returned unchanged, so the unit still fires its
   * best available shot rather than going silent. A `screen`-role unit, a
   * `Destroy` scenario, or a non-objective-aware tier (no `objectivePlan`)
   * also returns `validTargets` unchanged — target selection is identical to
   * the A3a coordinated-combat behavior.
   *
   * Pure with respect to RNG — consumes no `SeededRandom`.
   */
  // Longest live-weapon range — the reach the unit has standing on the
  // objective hex. A unit with no live weapons cannot discipline-filter.
  // Bounded bias: only narrow when at least one enemy is engageable from
  // the objective; otherwise keep the full set so the unit still fires.

  /**
   * Per `wire-bot-ai-helpers-and-capstone`: when the unit is retreating
   * we override the random walk/run/jump pick to call
   * `retreatMovementType`, which prefers Run, falls back to Walk, and
   * NEVER selects Jump. Otherwise the legacy behavior is preserved
   * (20% jump when available, then 60/40 run/walk).
   *
   * Per `add-ai-advanced-systems` (A4) design D1 / D6: when the bot's tier
   * enables advanced systems, the flat 20% jump roll is replaced by a
   * deterministic jump-tactics gate — `AIJumpTactics.evaluateJump` scores
   * the unit's best jump destination, and Jump is chosen only when that
   * score clears `JUMP_TACTICS_THRESHOLD`. This is a *deterministic*
   * decision: it consumes no `SeededRandom`. The legacy random roll is kept
   * for every non-advanced tier (`Green` / `Regular` / `Veteran`), so the
   * SimulationRunner golden traces — pinned to those tiers — see byte-
   * identical RNG consumption (design D6).
   *
   * `grid` and `enemies` are consulted only on the advanced-tier jump-gate
   * path; the non-advanced path ignores them entirely.
   */
  // Per A4 design D1: advanced-tier jump-tactics gate. Deterministic — no
  // `SeededRandom` draw. Jump is chosen only when a jump destination's
  // tactical score (terrain-clearing / elevation / charge-escape, net of
  // heat safety) clears the threshold. A heat-unsafe jump drives the score
  // deep negative, so it never clears the gate on heat grounds alone
  // (spec scenario "Heat-unsafe jump is rejected").
  // The jump did not clear the gate — fall through to the walk/run pick.
  // The advanced tier still draws ONE `next()` for the run/walk split so
  // the 60/40 instinct is preserved; only the jump *decision* is
  // deterministic, not the run-vs-walk one.

  /**
   * Per `add-ai-advanced-systems` (A4) design D1–D4: assemble the advanced
   * move-scoring fields for a unit — the jump-evaluation score, the
   * electronic-warfare context, and the vision context.
   *
   * Returns `{}` (no fields) when the bot's tier disables advanced systems,
   * so `scoreMove`'s three advanced terms stay inert and the unit plays pure
   * A1/A2/A3a/A3b movement — byte-identical to the pre-A4 bot.
   *
   * When advanced systems are enabled:
   *   - `jumpEvaluationScore` is computed once via `AIJumpTactics.evaluateJump`
   *     and applied (in `scoreMove`) to jump moves only.
   *   - `electronicWarfare` is threaded only when the caller supplied an
   *     `advancedContext` carrying the live EW snapshot — the advisor reads
   *     it, never writes it.
   *   - `vision` is derived from the grid and the enemy set — the advisor
   *     models spotting with the same LOS + sensor-range primitives the
   *     fog-of-war module uses.
   *
   * Pure with respect to RNG — consumes no `SeededRandom`.
   */
  // Jump-tactics score — the net tactical value of the unit's best jump
  // destination, precomputed once. `scoreMove` weights it on jump moves.
  // Vision context — derived from the grid and the enemy set. The advisor
  // values scouting unspotted enemies and breaking enemy spotting lines.
  // Electronic-warfare context — threaded only when the caller supplied a
  // live EW snapshot. Without it the ECM term has no state to read and is
  // simply omitted (it stays inert).
}

/**
 * Per `add-ai-advanced-systems` (A4) design D2: the advanced-systems context
 * a caller threads into `playMovementPhase` so the ECM advisor has live
 * electronic-warfare state to read.
 *
 * The vision advisor needs no extra context — it is derived from the grid
 * and enemy set already passed to `playMovementPhase`. The EW advisor, by
 * contrast, needs the live `IElectronicWarfareState` snapshot and the moving
 * unit's team id, neither of which is on `IAIUnitState` — hence this carrier.
 *
 * Omitting `advancedContext` (or running a non-advanced tier) leaves the ECM
 * term inert; the bot plays pure A1/A2/A3a/A3b movement.
 */
/** The team id of the moving unit — keys friendly vs. hostile EW sources. */
/** The live electronic-warfare snapshot. Read-only — never mutated. */

/**
 * Per `add-ai-advanced-systems` (A4) design D1 / open question: the jump-
 * tactics threshold. On an advanced tier the bot chooses Jump only when its
 * best jump destination's net tactical score clears this value. Sized at
 * elevation-gain scale (`ELEVATION_GAIN_PER_LEVEL = 150`) so a single level
 * of elevation gain, a charge escape, or ~2 MP of skipped terrain is enough
 * to commit to a jump — but an aimless jump over open ground (score `0`)
 * never clears it. Revisit after swarm-harness tuning.
 */

/**
 * Per `add-bot-retreat-behavior` § 2 (Trigger A) + `wire-bot-ai-helpers-and-capstone`:
 * structural-loss + vital-crit signals derived from session state.
 *
 * Structural ratio is the SPEC-MANDATED points-of-internal-structure ratio
 * `sum(starting - current) / sum(starting)` — NOT the legacy
 * count-of-destroyed-locations ratio. The previous implementation used
 * the location-count flavor, which fired only after entire locations
 * were torn off (much later than the spec intended). This implementation
 * matches MegaMek's `Mek.isCrippled` semantics: once accumulated
 * internal-structure damage crosses the threshold, the unit retreats.
 *
 * When `startingStructure` is empty (legacy callers / pre-bootstrap
 * units), ratio falls back to 0 — only the crit trigger can fire.
 *
 * Exported (file-scope helper) so unit tests can pin the math without
 * standing up a full BotPlayer instance.
 */
// Sum starting + current internal structure points across all known
// starting-structure locations. Locations missing from startingStructure
// are skipped (they were never seeded — pre-damage units in non-CompendiumAdapter
// wiring paths). Locations present in startingStructure but missing
// from currentStructure default to 0 (location obliterated).

/**
 * Per `add-ai-objective-awareness` (A3b): cube-coordinate hex distance
 * between two axial coordinates. Mirrors the inline distance math in
 * `playPhysicalAttackPhase` — kept local so `BotPlayer` stays free of a
 * `hexMath` import dependency. Pure function.
 */

/**
 * Per `wire-bot-ai-helpers-and-capstone`: heat budget projection needs
 * the movement heat the unit has already committed to this turn. We
 * mirror `calculateMovementHeat` from `utils/gameplay/movement` rather
 * than importing it to keep the BotPlayer module free of grid /
 * hex utility deps. Behavior must stay in sync with that helper.
 */

/**
 * Per `wire-bot-ai-helpers-and-capstone`: re-export the phase enum and
 * vital-component constants so test suites can assert on them without
 * reaching into the private internals.
 */
export const __testing__ = {
  computeRetreatSignals,
  VITAL_COMPONENT_TYPES,
  GamePhase,
};
