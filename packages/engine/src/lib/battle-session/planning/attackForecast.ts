import type { IAttackComposerContext } from '@/lib/battle-session/planning/attackComposerContext';
import type {
  IAttackIntentState,
  ICombatRangeHex,
  IGameSession,
  IGameState,
  IToHitModifier,
  IUnitGameState,
  IUnitToken,
  IWeaponStatus,
} from '@/types/gameplay';

import {
  focusTargetReducer,
  toggleWeaponAssignmentReducer,
  selectTargetIds,
  selectVolleyGroups,
} from '@/lib/battle-session/planning/attackIntent';
import { unitStateToToken } from '@/lib/battle-session/unitStateToToken';
import { GameSide, type Facing } from '@/types/gameplay';
import { aimedLocationOf, askedAimOf } from '@/utils/gameplay/aimedShots';
import { declaredWeaponIdsForTurn } from '@/utils/gameplay/attackLegality';
import { attackingUnitIdsForState } from '@/utils/gameplay/attackResolutionLifecycle';
import { fireTargetsThisTurn } from '@/utils/gameplay/attackTargets';
import { callableShots, calledShotCover } from '@/utils/gameplay/calledShots';
import { deriveCombatRangeHexes } from '@/utils/gameplay/combatProjection';
import { combatStateForProjection } from '@/utils/gameplay/combatProjection.state';
import { weaponBracketAtDistance } from '@/utils/gameplay/combatProjection.targeting';
import { deriveToHitProjection } from '@/utils/gameplay/combatProjection.toHit';
import { weaponImpactForStatus } from '@/utils/gameplay/combatProjection.weaponOptions';
import { loadedStatus } from '@/utils/gameplay/mmlRounds';
import { hasGunneryAptitude } from '@/utils/gameplay/naturalAptitude';
import { recordedSessionGrid } from '@/utils/gameplay/sessionTerrain';
import { getTwoD6HitProbability } from '@/utils/gameplay/toHit/forecast';
import { markTurretPivoted } from '@/utils/gameplay/vehicleTurretLifecycle';
import { viewerKnownCombatState } from '@/utils/gameplay/viewerTokenVisibility';
import { resolveWeaponFireMode } from '@/utils/gameplay/weaponAttackBuilder';
import { weaponAttackGeometry } from '@/utils/gameplay/weaponAttackDistance';
import {
  attackerArcContextFromUnitState,
  filterWeaponsInMountArc,
  resolveAttackerTorsoFacing,
} from '@/utils/gameplay/weaponMountFiringArc';
import { entryAt } from '@/utils/indexed';

function buildComposerProjectionInputs({
  session,
  viewState,
  attackerId,
  attackerUnit,
  composedTwist,
  composedFrontTurret,
  targetId,
  gunnery,
}: {
  readonly session: IGameSession;
  readonly viewState: IGameState;
  readonly attackerId: string;
  readonly attackerUnit: IUnitGameState;
  readonly composedTwist: IAttackIntentState['composedTwist'];
  readonly composedFrontTurret?: IAttackIntentState['composedFrontTurret'];
  readonly targetId: string;
  readonly gunnery: number;
}): {
  readonly attacker: IUnitToken;
  readonly tokens: readonly IUnitToken[];
  readonly combatState: IGameState;
} {
  const unitsById = new Map(session.units.map((u) => [u.id, u]));
  const baseState = combatStateForProjection(viewState);
  const patchedUnits: Record<string, IUnitGameState> = {};
  const tokens: IUnitToken[] = [];

  for (const [unitId, rawState] of Object.entries(baseState.units)) {
    const def = unitsById.get(unitId);
    const isAttacker = unitId === attackerId;
    const state = isAttacker ? attackerUnit : rawState;
    const side =
      state.side ??
      def?.side ??
      (isAttacker ? GameSide.Player : GameSide.Opponent);
    const patchedState: IUnitGameState = {
      ...state,
      id: state.id ?? unitId,
      unitType: state.unitType ?? def?.unitType,
      side,
      ...(isAttacker ? { gunnery: state.gunnery ?? gunnery } : {}),
    };
    const projectedState: IUnitGameState = isAttacker
      ? {
          ...patchedState,
          secondaryFacing: resolveAttackerTorsoFacing(
            attackerArcContextFromUnitState(unitId, patchedState, {
              unitType: def?.unitType,
              composedTwist,
            }),
          ),
          torsoTwist: undefined,
          ...draftedTurrets(patchedState, composedTwist, composedFrontTurret),
        }
      : patchedState;
    patchedUnits[unitId] = projectedState;

    tokens.push(
      unitStateToToken(
        unitId,
        projectedState,
        {
          name: def?.name ?? unitId,
          side,
          unitType: projectedState.unitType,
        },
        {
          isSelected: isAttacker,
          isActiveTarget: unitId === targetId,
          isValidTarget: unitId === targetId,
        },
      ),
    );
  }

  const attacker = tokens.find((token) => token.unitId === attackerId)!;
  const combatState: IGameState = {
    ...baseState,
    units: patchedUnits,
  };
  return { attacker, tokens, combatState };
}

/** What firing will have recorded for the drafted turret turns: the front
 * turret's bearing, and a chin turret's pivot penalty. */
function draftedTurrets(
  unit: IUnitGameState,
  main: Facing | null,
  front: Facing | null | undefined,
): Partial<IUnitGameState> {
  if (unit.combatState?.kind !== 'vehicle') return {};
  const turnsMain =
    main !== null && main !== (unit.secondaryFacing ?? unit.facing);
  return {
    ...(front != null
      ? { frontTurretOffset: (front - unit.facing + 6) % 6 }
      : {}),
    ...(turnsMain
      ? {
          combatState: {
            kind: 'vehicle',
            state: markTurretPivoted(unit.combatState.state),
          },
        }
      : {}),
  };
}

type ForecastRows = Map<
  string,
  {
    finalToHit: number;
    hitProbability: number;
    damage: number;
    /** What being a secondary target adds to this shot's target number. */
    secondaryPenalty: number;
  }
>;

export function forecastByWeaponId(
  intent: IAttackIntentState,
  context: IAttackComposerContext,
): ForecastRows {
  return projectComposerAssignments(intent, context).forecasts;
}

/** The weapons declared earlier this turn, then the drafted volley's. */
export function composedWeaponIds(
  intent: IAttackIntentState,
  session: IGameSession,
  attackerId: string,
): readonly string[] {
  return [
    ...declaredWeaponIdsForTurn(session, attackerId),
    ...selectVolleyGroups(intent).flatMap(({ weaponIds }) => weaponIds),
  ];
}

/** The turn's targets in order: a hex already shot at, then the draft's. */
export function firedTargetsOf(
  intent: IAttackIntentState,
  { session, attackerId }: IAttackComposerContext,
): readonly string[] {
  const fired =
    session && attackerId ? fireTargetsThisTurn(session, attackerId) : [];
  return [...new Set([...fired, ...selectTargetIds(intent)])];
}

/** The first target of the turn. */
export function primaryTargetOf(
  intent: IAttackIntentState,
  context: IAttackComposerContext,
): string | undefined {
  return firedTargetsOf(intent, context)[0];
}

type VolleyGroup = ReturnType<typeof selectVolleyGroups>[number];

interface IComposerProjection {
  focusedCombat?: ICombatRangeHex;
  readonly forecasts: ForecastRows;
  readonly blockedReasons: ReadonlyMap<string, string>;
  readonly indirect: ReadonlySet<string>;
}

/** The palette, ledger and Fire button consume one projection per target. */
export function projectComposerAssignments(
  intent: IAttackIntentState,
  context: IAttackComposerContext,
): IComposerProjection {
  return projectVolleyGroups(
    selectVolleyGroups(intent),
    firedTargetsOf(intent, context),
    intent,
    context,
  );
}

/**
 * Ready-card readings: what each UNASSIGNED weapon would show once
 * assigned to the focused target. It runs the same projection over the
 * group that toggling would build (the focused target's assigned weapons
 * plus the candidates, primary unchanged or the focused target when the
 * volley is empty), so a reading equals the forecast assignment then shows.
 * Never writes intent.
 */
export function projectFocusedTargetPreview(
  intent: IAttackIntentState,
  context: IAttackComposerContext,
): ForecastRows {
  return projectCandidates(intent, context).forecasts;
}

export interface IComposerReadings {
  readonly intent: IAttackIntentState;
  readonly context: IAttackComposerContext;
  readonly projection: IComposerProjection;
  readonly preview: ForecastRows;
  readonly combat?: ICombatRangeHex;
}

/** Keep the exact projection behind the displayed weapon rows for the map. */
export function composerReadings(
  intent: IAttackIntentState,
  context: IAttackComposerContext,
): IComposerReadings {
  const projection = projectComposerAssignments(intent, context);
  const candidates = projectCandidates(intent, context);
  const assigned = intent.assignments.some(
    (a) => a.targetId === intent.focusedTargetId,
  );
  return {
    intent,
    context,
    projection,
    preview: candidates.forecasts,
    combat: assigned ? projection.focusedCombat : candidates.focusedCombat,
  };
}

function projectCandidates(
  intent: IAttackIntentState,
  context: IAttackComposerContext,
): Pick<IComposerProjection, 'forecasts' | 'focusedCombat'> {
  const focusedTargetId = intent.focusedTargetId;
  if (focusedTargetId === null) return { forecasts: new Map() };
  const assigned = new Set(intent.assignments.map((a) => a.weaponId));
  const candidates = context.weapons
    .filter((weapon) => !assigned.has(weapon.id))
    .map((weapon) => weapon.id);
  if (candidates.length === 0) return { forecasts: new Map() };
  const focusedGroup = selectVolleyGroups(intent).find(
    (group) => group.targetId === focusedTargetId,
  );
  // Assigned weapons keep their aim; a candidate would take the target's.
  const targetAim = intent.aimedLocations?.[focusedTargetId];
  const assignedIds = focusedGroup?.weaponIds ?? [];
  const aims = [
    ...assignedIds.map((id) => [id, askedAimOf(focusedGroup!, id)] as const),
    ...candidates.map((id) => [id, targetAim] as const),
  ].flatMap(([id, aim]) => (aim ? [[id, aim] as const] : []));
  const previewGroup: VolleyGroup = {
    targetId: focusedTargetId,
    weaponIds: [...assignedIds, ...candidates],
    modesByWeaponId: focusedGroup?.modesByWeaponId ?? {},
    calledShots: focusedGroup?.calledShots,
    aimedLocationsByWeaponId: Object.fromEntries(aims),
  };
  const { forecasts, focusedCombat } = projectVolleyGroups(
    [previewGroup],
    [...firedTargetsOf(intent, context), focusedTargetId],
    intent,
    context,
  );
  const candidateIds = new Set(candidates);
  return {
    focusedCombat,
    forecasts: new Map(
      [...forecasts].filter(([weaponId]) => candidateIds.has(weaponId)),
    ),
  };
}

/** Price a mount as if the player assigned it here. Moving the first
 * assignment can change which target is primary. Reuse the intent reducers
 * and project just the group that would receive the weapon. */
export function previewWeaponAtTarget(
  context: IAttackComposerContext,
  intent: IAttackIntentState,
  weaponId: string,
  targetId: string,
): ICombatRangeHex | undefined {
  const focus = focusTargetReducer(intent, targetId);
  const draft = focus.assignments.some(
    (a) => a.targetId === targetId && a.weaponId === weaponId,
  )
    ? focus
    : toggleWeaponAssignmentReducer(focus, weaponId);
  const group = selectVolleyGroups(draft).find((g) => g.targetId === targetId);
  if (!group) return undefined;
  return projectVolleyGroups(
    [{ ...group, weaponIds: [weaponId] }],
    firedTargetsOf(draft, context),
    draft,
    context,
  ).focusedCombat;
}

function projectVolleyGroups(
  groups: readonly VolleyGroup[],
  firedTargetIds: readonly string[] | undefined,
  intent: IAttackIntentState,
  context: IAttackComposerContext,
): IComposerProjection {
  const forecasts: ForecastRows = new Map();
  const blockedReasons = new Map<string, string>();
  const indirect = new Set<string>();
  const result: IComposerProjection = { forecasts, blockedReasons, indirect };
  const { unit, session } = context;
  if (!unit || !session) return result;
  const attackerId = context.attackerId ?? unit.id;
  if (!session.currentState.units[attackerId]) return result;
  const grid = context.grid ?? recordedSessionGrid(session);
  const weaponsById = new Map(context.weapons.map((w) => [w.id, w]));
  const attackingUnitIds = attackingUnitIdsForState(
    session.currentState,
    session.events,
  );
  // View-only: LOS blockers and units come from what the viewer can see,
  // the same units as the map's projection frame.
  const viewState = context.viewerTokens
    ? viewerKnownCombatState(session.currentState, context.viewerTokens)
    : session.currentState;
  if (!viewState.units[attackerId]) return result;

  const declaredWeaponIds = composedWeaponIds(intent, session, attackerId);
  for (const group of groups) {
    const { targetId, weaponIds, modesByWeaponId } = group;
    const targetUnit = viewState.units[targetId];
    if (!targetUnit) continue;
    const weapons = weaponIds
      .map((weaponId) => weaponsById.get(weaponId))
      .filter((weapon): weapon is IWeaponStatus => weapon !== undefined)
      .map((weapon) => {
        const chosen = modesByWeaponId[weapon.id];
        const mode = resolveWeaponFireMode(
          weapon.id,
          chosen,
          weapon.name,
          unit,
        );
        // Nothing chosen leaves the trajectory open; an LB-X autocannon with
        // no slugs left still fires its cluster rounds.
        const aimedLocation = aimedLocationOf(
          unit,
          targetUnit,
          { ...weapon, mode },
          askedAimOf(group, weapon.id),
        );
        const call = group.calledShots?.[weapon.id];
        const called =
          call !== undefined &&
          !aimedLocation &&
          callableShots(
            session.config?.optionalRules,
            targetUnit,
            calledShotCover(grid, unit, targetUnit),
          ).includes(call);
        return {
          ...weapon,
          ...(called && { calledShot: true }),
          ...((chosen || mode !== 'Direct') && { mode }),
          ...(aimedLocation && { aimedLocation }),
        };
      })
      .map((weapon) => loadedStatus(weapon, unit.ammoState));
    if (weapons.length === 0) continue;
    const { attacker, tokens, combatState } = buildComposerProjectionInputs({
      session,
      viewState,
      attackerId,
      attackerUnit: unit,
      composedTwist: intent.composedTwist,
      composedFrontTurret: intent.composedFrontTurret,
      targetId,
      gunnery: context.gunnery,
    });
    const common = {
      attacker,
      targetUnitId: targetId,
      firedTargetIds,
      declaredWeaponIds,
      combatState,
      optionalRules: session.config?.optionalRules,
      environmentalConditions: session.config?.environmentalConditions,
    };
    if (grid) {
      const projection = deriveCombatRangeHexes({
        ...common,
        attackingUnitIds,
        hexes: [targetUnit.position],
        grid,
        tokens,
        weapons,
      })[0];
      if (
        targetId === intent.focusedTargetId &&
        projection?.visibleTargetUnitIds.includes(targetId) &&
        (!projection.attackable ||
          projection.validTargetUnitIds.includes(targetId))
      ) {
        result.focusedCombat = projection;
      }
      for (const option of projection?.weaponRangeOptions ?? []) {
        if (
          option.toHitNumber !== undefined &&
          Number.isFinite(option.toHitNumber)
        ) {
          forecasts.set(
            option.weaponId,
            forecastRow(
              option.toHitNumber,
              option.damage,
              hasGunneryAptitude(unit.abilities),
              option.toHitModifiers,
            ),
          );
          if (projection?.indirectFireAvailable) indirect.add(option.weaponId);
        } else {
          const reason =
            option.blockedReason ?? projection?.attackInvalidDetails;
          if (reason) blockedReasons.set(option.weaponId, reason);
        }
      }
      continue;
    }

    // Legacy boardless sessions can establish range and arc, but cannot
    // establish terrain, cover or spotting. Use the normal per-shot rules.
    // Compute.java:2003-2017,2114-2124: grounded DropShips measure from
    // their closest occupied hex.
    // The composer's combat state keeps every unit of the view state.
    const combatAttacker = entryAt(combatState.units, attackerId);
    const combatTarget = entryAt(combatState.units, targetId);
    const { distance, targetFootprint } = weaponAttackGeometry(
      combatAttacker,
      combatTarget,
    );
    const arc = attackerArcContextFromUnitState(attackerId, combatAttacker);
    for (const weapon of filterWeaponsInMountArc(
      arc,
      weapons,
      targetUnit.position,
      distance,
      targetFootprint,
    )) {
      const shot = deriveToHitProjection({
        ...common,
        distance,
        weapons: [weapon],
        targetPartialCover: false,
        rangeBracket: weaponBracketAtDistance(weapon, distance),
      });
      if (shot && Number.isFinite(shot.toHitNumber))
        forecasts.set(
          weapon.id,
          forecastRow(
            shot.toHitNumber,
            weaponImpactForStatus(weapon, distance, combatTarget, unit).damage,
            hasGunneryAptitude(unit.abilities),
            shot.toHitModifiers,
          ),
        );
    }
  }
  return result;
}

/** The secondary-target penalty and what the shooter has against it. */
const SECONDARY_TARGET_MODIFIERS: readonly string[] = [
  'Secondary Target',
  'Multi-Trac',
  'Multi-Tasker',
];

function forecastRow(
  finalToHit: number,
  damage: number,
  aptitude: boolean,
  modifiers: readonly IToHitModifier[] = [],
) {
  return {
    finalToHit,
    hitProbability: getTwoD6HitProbability(finalToHit, aptitude),
    damage,
    secondaryPenalty: modifiers
      .filter(({ name }) => SECONDARY_TARGET_MODIFIERS.includes(name))
      .reduce((sum, { value }) => sum + value, 0),
  };
}
