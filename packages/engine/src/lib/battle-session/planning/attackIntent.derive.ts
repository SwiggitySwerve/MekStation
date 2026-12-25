/**
 * Attack Intent derived-state helpers (change `attack-phase-intent-composer`,
 * design D5/D6/D7) — the pure derivation layer between the stored
 * `IAttackIntentState` and the composer UI.
 *
 * Every value here is DERIVED, never stored, and every rules number is
 * consumed verbatim from existing code paths:
 *   - per-weapon legality → `deriveCombatWeaponRangeOptions`
 *     (`combatProjection.weaponOptions`) with the target arc recomputed
 *     under the composed twist (D7 live recomputation);
 *   - secondary-target penalty → `ISecondaryTarget` context consumed by
 *     `calculateToHit` via `calculateSecondaryTargetModifier`
 *     (`secondary-target-tracking`, consumed as-is);
 *   - ledger totals → weapon impact values (`weaponImpactForStatus`) and
 *     the 2d6 forecast probabilities the caller sources from
 *     `buildToHitForecast`.
 *
 * There is NO UI-local attack math in this module — it composes existing
 * calculators and aggregates their outputs.
 */

import type {
  Facing,
  IAttackIntentState,
  ICombatWeaponRangeOption,
  IGameUnit,
  IHexCoordinate,
  IHexGrid,
  ISecondaryTarget,
  IUnitGameState,
  IWeaponStatus,
  TokenUnitType,
} from '@/types/gameplay';
import type { FiringArc } from '@/types/gameplay';
import type { TorsoTwistDirection } from '@/utils/gameplay/firingArc';

import { selectTargetIds } from '@/lib/battle-session/planning/attackIntent';
import {
  flightAttackBlockedReason,
  unitsPassing,
} from '@/utils/gameplay/aerospace/flightAttack';
import { secondaryTargetForPosition } from '@/utils/gameplay/attackTargets';
import { fireModeHeat } from '@/utils/gameplay/autocannonModes';
import {
  deriveCombatWeaponRangeOptions,
  weaponImpactForStatus,
} from '@/utils/gameplay/combatProjection.weaponOptions';
import { determineArc } from '@/utils/gameplay/firingArcs';
import { hexDistance } from '@/utils/gameplay/hexMath';
import {
  weaponAttackGeometry,
  type IWeaponRangeEndpoint,
} from '@/utils/gameplay/weaponAttackDistance';
import {
  attackerArcContextFromUnitState,
  resolveAttackerTorsoFacing,
  type IAttackerArcContext,
} from '@/utils/gameplay/weaponMountFiringArc';

/** Attacker geometry the derivations need — position + base facing (+ optional twist/posture/type metadata). */
export interface IIntentAttackerGeometry {
  readonly position: IHexCoordinate;
  readonly facing: Facing;
  readonly secondaryFacing?: Facing;
  readonly frontTurretFacing?: Facing;
  readonly torsoTwist?: TorsoTwistDirection;
  readonly prone?: boolean;
  readonly unitType?: string | null;
  readonly tokenUnitType?: TokenUnitType | null;
  readonly combatStateKind?: string | null;
}

function intentAttackerArcContext(
  attacker: IIntentAttackerGeometry,
  composedTwist: Facing | null,
  composedFrontTurret?: Facing | null,
): IAttackerArcContext {
  return {
    unitId: '_composer-attacker',
    position: attacker.position,
    facing: attacker.facing,
    secondaryFacing: attacker.secondaryFacing,
    torsoTwist: attacker.torsoTwist,
    composedTwist,
    frontTurretFacing: attacker.frontTurretFacing,
    composedFrontTurret,
    prone: attacker.prone === true,
    unitType: attacker.unitType,
    tokenUnitType: attacker.tokenUnitType,
    combatStateKind: attacker.combatStateKind,
  };
}

/**
 * The torso/secondary facing arc math should use while composing: the
 * composed twist when one is set, the unit's committed torso facing or base
 * facing otherwise (D7), clamped to base facing when prone or non-Mech.
 */
export function effectiveAttackerFacing(
  facing: Facing,
  composedTwist: Facing | null,
  options?: Pick<
    IIntentAttackerGeometry,
    | 'secondaryFacing'
    | 'torsoTwist'
    | 'prone'
    | 'unitType'
    | 'tokenUnitType'
    | 'combatStateKind'
  >,
): Facing {
  return resolveAttackerTorsoFacing({
    facing,
    composedTwist,
    secondaryFacing: options?.secondaryFacing,
    torsoTwist: options?.torsoTwist,
    prone: options?.prone,
    unitType: options?.unitType,
    tokenUnitType: options?.tokenUnitType,
    combatStateKind: options?.combatStateKind,
  });
}

/**
 * Which arc the target sits in relative to the attacker's effective torso
 * facing under the composed twist.
 */
export function deriveTargetArcUnderIntent(
  attacker: IIntentAttackerGeometry,
  composedTwist: Facing | null,
  targetPosition: IHexCoordinate,
): FiringArc {
  const context = intentAttackerArcContext(attacker, composedTwist);
  return determineArc(
    {
      unitId: '_composer-attacker',
      coord: attacker.position,
      facing: resolveAttackerTorsoFacing(context),
      prone: attacker.prone === true,
    },
    targetPosition,
  ).arc;
}

/**
 * Per-weapon legality rows for one candidate target, mount- and twist-aware (D7):
 * range / arc / environment / readiness gating with rules-backed
 * `blockedReason`s, consumed verbatim from `deriveCombatWeaponRangeOptions`.
 * Torso and arm weapons follow effective torso facing while leg-mounted and
 * non-Mech weapons remain anchored to primary facing.
 */
export function deriveWeaponLegalityForTarget({
  weapons,
  attacker,
  composedTwist,
  composedFrontTurret,
  targetPosition,
  grid,
  minimumRangeApplies,
  weaponRuleBlockedReason,
  rangeEndpoints,
}: {
  readonly weapons: readonly IWeaponStatus[];
  readonly attacker: IIntentAttackerGeometry;
  readonly composedTwist: Facing | null;
  readonly composedFrontTurret?: Facing | null;
  readonly targetPosition: IHexCoordinate;
  readonly grid: IHexGrid;
  readonly minimumRangeApplies: boolean;
  readonly weaponRuleBlockedReason?: (
    weapon: IWeaponStatus,
  ) => string | undefined;
  /**
   * The real attacker and target units, when known. Range is then measured
   * by `weaponAttackGeometry` (grounded DropShip footprints), otherwise
   * between the two centre hexes.
   */
  readonly rangeEndpoints?: {
    readonly attacker: IWeaponRangeEndpoint;
    readonly target: IWeaponRangeEndpoint;
  };
}): readonly ICombatWeaponRangeOption[] {
  const geometry = rangeEndpoints
    ? weaponAttackGeometry(
        rangeEndpoints.attacker,
        rangeEndpoints.target,
        targetPosition,
        attacker.position,
      )
    : { distance: hexDistance(attacker.position, targetPosition) };
  const attackerContext = intentAttackerArcContext(
    attacker,
    composedTwist,
    composedFrontTurret,
  );
  return deriveCombatWeaponRangeOptions({
    weapons,
    ...geometry,
    attacker: attackerContext,
    grid,
    attackerPosition: attacker.position,
    targetPosition,
    minimumRangeApplies,
    weaponRuleBlockedReason,
  });
}

type IntentTargetGeometry = Required<
  Pick<
    Parameters<typeof deriveWeaponLegalityForTarget>[0],
    'attacker' | 'targetPosition' | 'rangeEndpoints' | 'weaponRuleBlockedReason'
  >
>;

/** The map and the composer use live positions and the same roster fallback. */
export function intentWeaponGeometry(
  attackerId: string,
  unit: IUnitGameState,
  roster: readonly Pick<IGameUnit, 'id' | 'unitType'>[],
): {
  readonly attacker: IAttackerArcContext;
  forTarget(target: IUnitGameState): IntentTargetGeometry;
} {
  const types = new Map(roster.map((entry) => [entry.id, entry.unitType]));
  function withType(state: IUnitGameState, id = state.id) {
    if (state.unitType !== undefined) return state;
    return { ...state, unitType: types.get(id) };
  }
  const attackerUnit = withType(unit, attackerId);
  const attacker = attackerArcContextFromUnitState(attackerId, attackerUnit);
  return {
    attacker,
    forTarget(live: IUnitGameState): IntentTargetGeometry {
      const target = withType(live);
      const passing = unitsPassing(
        { [attackerId]: attackerUnit, [target.id]: target },
        attackerId,
        target.id,
      );
      const from = passing[attackerId] ?? attackerUnit;
      const to = passing[target.id] ?? target;
      return {
        attacker:
          from === attackerUnit
            ? attacker
            : attackerArcContextFromUnitState(attackerId, from),
        targetPosition: to.position,
        rangeEndpoints: { attacker: from, target: to },
        weaponRuleBlockedReason: () => flightAttackBlockedReason(from, to),
      };
    },
  };
}

/**
 * The `ISecondaryTarget` context an assignment against `targetId` feeds
 * into `calculateToHit` (via `IAttackerState.secondaryTarget`): the
 * volley's non-primary targets take the secondary-target penalty — +1 in
 * the attacker's (twist-adjusted) front arc, +2 elsewhere — per
 * `secondary-target-tracking`, consumed as-is (D8). `undefined` for the
 * primary target and for those a crew's gunner fires at freely (no modifier
 * row at all).
 */
export function deriveSecondaryTargetContext(
  state: IAttackIntentState,
  targetId: string,
  attacker: IIntentAttackerGeometry,
  targetPosition: IHexCoordinate,
  primaryTargets?: number,
  firedTargetIds: readonly string[] = selectTargetIds(state),
): ISecondaryTarget | undefined {
  return secondaryTargetForPosition(
    intentAttackerArcContext(
      attacker,
      state.composedTwist,
      state.composedFrontTurret,
    ),
    targetPosition,
    targetId,
    firedTargetIds,
    primaryTargets,
  );
}

/** Live ledger totals for the composed volley (Heat and Effect Ledger). */
export interface IVolleyLedgerTotals {
  /** Heat generated by the assigned weapons alone. */
  readonly weaponHeat: number;
  /** Weapon heat on top of banked movement heat. */
  readonly totalHeat: number;
  /** Total heat minus dissipation — what actually banks this turn. */
  readonly netHeat: number;
  /** Σ (weapon damage × per-weapon hit probability). */
  readonly expectedDamage: number;
  /** P(at least one assigned weapon hits), 0–100. */
  readonly volleyHitProbability: number;
}

/**
 * Total the composed volley live: heat over banked movement heat, expected
 * damage, and the volley-level hit probability. Damage/heat values come
 * from the same `weaponImpactForStatus` numbers the combat projection
 * uses; per-weapon probabilities come from the caller's
 * `buildToHitForecast` rows (0–100) keyed by weapon id — weapons without
 * a forecast row (e.g. blocked) contribute 0 probability but still count
 * their heat, because a fired weapon heats up whether or not it hits.
 */
export function deriveVolleyLedgerTotals({
  state,
  weapons,
  hitProbabilityByWeaponId,
  movementHeat,
  heatDissipation,
}: {
  readonly state: IAttackIntentState;
  readonly weapons: readonly IWeaponStatus[];
  readonly hitProbabilityByWeaponId: Readonly<Record<string, number>>;
  readonly movementHeat: number;
  readonly heatDissipation: number;
}): IVolleyLedgerTotals {
  const byId = new Map(weapons.map((weapon) => [weapon.id, weapon]));
  let weaponHeat = 0;
  let expectedDamage = 0;
  let allMissProbability = 1;
  for (const assignment of state.assignments) {
    const weapon = byId.get(assignment.weaponId);
    if (!weapon) continue;
    const impact = weaponImpactForStatus(weapon);
    const hitProbability =
      (hitProbabilityByWeaponId[assignment.weaponId] ?? 0) / 100;
    weaponHeat += fireModeHeat(impact.heat, assignment.mode);
    expectedDamage += impact.damage * hitProbability;
    allMissProbability *= 1 - hitProbability;
  }
  const totalHeat = weaponHeat + movementHeat;
  return {
    weaponHeat,
    totalHeat,
    netHeat: totalHeat - heatDissipation,
    expectedDamage,
    volleyHitProbability: (1 - allMissProbability) * 100,
  };
}
