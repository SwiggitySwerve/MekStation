import type {
  IAttackIntentState,
  IGameSession,
  IGameState,
  IUnitGameState,
  IUnitToken,
  IWeaponStatus,
} from '@/types/gameplay';

import { unitStateToToken } from '@/lib/gameplay/unitStateToToken';
import {
  selectPrimaryTargetId,
  selectVolleyGroups,
} from '@/stores/useGameplayStore.attackIntent';
import { GameSide } from '@/types/gameplay';
import { attackingUnitIdsForState } from '@/utils/gameplay/attackResolutionLifecycle';
import { deriveCombatRangeHexes } from '@/utils/gameplay/combatProjection';
import { combatStateForProjection } from '@/utils/gameplay/combatProjection.state';
import { weaponBracketAtDistance } from '@/utils/gameplay/combatProjection.targeting';
import { deriveToHitProjection } from '@/utils/gameplay/combatProjection.toHit';
import { recordedSessionGrid } from '@/utils/gameplay/sessionTerrain';
import { getTwoD6HitProbability } from '@/utils/gameplay/toHit/forecast';
import { resolveWeaponFireMode } from '@/utils/gameplay/weaponAttackBuilder';
import { weaponAttackGeometry } from '@/utils/gameplay/weaponAttackDistance';
import {
  attackerArcContextFromUnitState,
  filterWeaponsInMountArc,
  resolveAttackerTorsoFacing,
} from '@/utils/gameplay/weaponMountFiringArc';

import type { IAttackComposerContext } from './composer.types';

import { viewerKnownCombatState } from '../fogVisibility';

function buildComposerProjectionInputs({
  session,
  viewState,
  attackerId,
  attackerUnit,
  composedTwist,
  targetId,
  gunnery,
}: {
  readonly session: IGameSession;
  readonly viewState: IGameState;
  readonly attackerId: string;
  readonly attackerUnit: IUnitGameState;
  readonly composedTwist: IAttackIntentState['composedTwist'];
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

type ForecastRows = Map<string, { finalToHit: number; hitProbability: number }>;

export function forecastByWeaponId(
  intent: IAttackIntentState,
  context: IAttackComposerContext,
): ForecastRows {
  return projectComposerAssignments(intent, context).forecasts;
}

type VolleyGroup = ReturnType<typeof selectVolleyGroups>[number];

interface IComposerProjection {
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
    selectPrimaryTargetId(intent) ?? undefined,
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
  const focusedTargetId = intent.focusedTargetId;
  if (focusedTargetId === null) return new Map();
  const assigned = new Set(intent.assignments.map((a) => a.weaponId));
  const candidates = context.weapons
    .filter((weapon) => !assigned.has(weapon.id))
    .map((weapon) => weapon.id);
  if (candidates.length === 0) return new Map();
  const focusedGroup = selectVolleyGroups(intent).find(
    (group) => group.targetId === focusedTargetId,
  );
  const previewGroup: VolleyGroup = {
    targetId: focusedTargetId,
    weaponIds: [...(focusedGroup?.weaponIds ?? []), ...candidates],
    modesByWeaponId: focusedGroup?.modesByWeaponId ?? {},
  };
  const { forecasts } = projectVolleyGroups(
    [previewGroup],
    selectPrimaryTargetId(intent) ?? focusedTargetId,
    intent,
    context,
  );
  const candidateIds = new Set(candidates);
  return new Map(
    [...forecasts].filter(([weaponId]) => candidateIds.has(weaponId)),
  );
}

function projectVolleyGroups(
  groups: readonly VolleyGroup[],
  primaryTargetId: string | undefined,
  intent: IAttackIntentState,
  context: IAttackComposerContext,
): IComposerProjection {
  const forecasts: ForecastRows = new Map();
  const blockedReasons = new Map<string, string>();
  const indirect = new Set<string>();
  const result = { forecasts, blockedReasons, indirect };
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

  for (const { targetId, weaponIds, modesByWeaponId } of groups) {
    const targetUnit = viewState.units[targetId];
    if (!targetUnit) continue;
    const weapons = weaponIds
      .map((weaponId) => weaponsById.get(weaponId))
      .filter((weapon): weapon is IWeaponStatus => weapon !== undefined)
      .map((weapon) =>
        modesByWeaponId[weapon.id]
          ? {
              ...weapon,
              mode: resolveWeaponFireMode(
                weapon.id,
                modesByWeaponId[weapon.id],
              ),
            }
          : weapon,
      );
    if (weapons.length === 0) continue;
    const { attacker, tokens, combatState } = buildComposerProjectionInputs({
      session,
      viewState,
      attackerId,
      attackerUnit: unit,
      composedTwist: intent.composedTwist,
      targetId,
      gunnery: context.gunnery,
    });
    const common = {
      attacker,
      targetUnitId: targetId,
      primaryTargetId,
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
      for (const option of projection?.weaponRangeOptions ?? []) {
        if (
          option.toHitNumber !== undefined &&
          Number.isFinite(option.toHitNumber)
        ) {
          forecasts.set(option.weaponId, forecastRow(option.toHitNumber));
          if (projection.indirectFireAvailable) indirect.add(option.weaponId);
        } else {
          const reason =
            option.blockedReason ?? projection.attackInvalidDetails;
          if (reason) blockedReasons.set(option.weaponId, reason);
        }
      }
      continue;
    }

    // Legacy boardless sessions can establish range and arc, but cannot
    // establish terrain, cover or spotting. Use the normal per-shot rules.
    // Compute.java:2003-2017,2114-2124: grounded DropShips measure from
    // their closest occupied hex.
    const { distance, targetFootprint } = weaponAttackGeometry(
      combatState.units[attackerId],
      combatState.units[targetId],
    );
    const arc = attackerArcContextFromUnitState(
      attackerId,
      combatState.units[attackerId],
    );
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
        forecasts.set(weapon.id, forecastRow(shot.toHitNumber));
    }
  }
  return result;
}

function forecastRow(finalToHit: number) {
  return { finalToHit, hitProbability: getTwoD6HitProbability(finalToHit) };
}
