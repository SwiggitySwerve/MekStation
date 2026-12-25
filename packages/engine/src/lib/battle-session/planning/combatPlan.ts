import type { IPlannedMovement } from '@/lib/battle-session/planning/plannedOrders';
import type { ISelectedUnitProjection } from '@/lib/battle-session/planning/selectedUnit';
import type { IGameSession, IHexGrid, IUnitToken } from '@/types/gameplay';
import type { IToHitForecastOptions } from '@/utils/gameplay/toHit/forecast';

import { MovementType } from '@/types/gameplay';
import { buildEnvironmentalAttackModifiers } from '@/utils/gameplay/combatProjection.conditions';
import { combatStateForProjection } from '@/utils/gameplay/combatProjection.state';
import { boardNarcPodModifiers } from '@/utils/gameplay/designatorMarkers';
import { hexEquals } from '@/utils/gameplay/hexMath';
import { loadedSemiGuided } from '@/utils/gameplay/indirectFireSemiGuided';
import {
  buildWeaponAttackAttackerToHitState,
  combineAttackModifiers,
} from '@/utils/gameplay/toHit/stateHydration';
import { viewerKnownCombatState } from '@/utils/gameplay/viewerTokenVisibility';
import { c3TargetingForAttack } from '@/utils/gameplay/weaponAttackRange';

interface MovementPlanMetrics {
  readonly movementType: MovementType;
  readonly mpCost: number;
  readonly jumpHexes?: number;
}

export function createMovementPlan(
  movementType: MovementType,
  selected: ISelectedUnitProjection | null,
): IPlannedMovement | null {
  if (!selected) return null;

  return {
    unitId: selected.id,
    destination: selected.state.position,
    facing: selected.state.facing,
    movementType,
    path: [],
  };
}

export function isMovementPlanReady(
  plannedMovement: IPlannedMovement | null,
  selected: ISelectedUnitProjection | null,
): boolean {
  if (!plannedMovement || !selected) return false;
  return !hexEquals(plannedMovement.destination, selected.state.position);
}

export function movementPlanMetrics(
  plannedMovement: IPlannedMovement | null,
): MovementPlanMetrics {
  const movementType = plannedMovement?.movementType ?? MovementType.Walk;
  const mpCost = plannedMovement?.mpCost ?? plannedMovement?.path.length ?? 0;

  return {
    movementType,
    mpCost,
    jumpHexes: movementType === MovementType.Jump ? mpCost : undefined,
  };
}

export function forecastOptionsForAttackPlan({
  isIndirectFire,
  indirectFirePenalty,
  grid,
  viewerTokens,
  selected,
  session,
  targetUnitId,
}: {
  readonly isIndirectFire: boolean;
  readonly grid?: IHexGrid;
  /**
   * The viewer's map tokens. When given, the options read only the units the
   * viewer can see (`viewerKnownCombatState`). Omitted means a
   * full-information view.
   */
  readonly viewerTokens?: readonly IUnitToken[];
  readonly indirectFirePenalty?: number;
  readonly selected: ISelectedUnitProjection | null;
  readonly session: IGameSession | null;
  readonly targetUnitId: string | null;
}): IToHitForecastOptions | undefined {
  if (!selected || !session || !targetUnitId) return undefined;
  const viewState = viewerTokens
    ? viewerKnownCombatState(session.currentState, viewerTokens)
    : session.currentState;
  const targetUnit = viewState.units[targetUnitId];
  if (!targetUnit) return undefined;
  const network =
    !isIndirectFire && combatStateForProjection(viewState).c3State;
  return {
    ...(viewState.rangedRules && { rules: viewState.rangedRules }),
    ...(network && {
      c3Targeting: c3TargetingForAttack(selected.id, network, {
        grid,
        session,
        combatState: viewState,
        optionalRules: session.config.optionalRules,
        targetPosition: targetUnit.position,
        targetId: targetUnitId,
      }),
    }),
    attackerForWeapon: (weapon) => {
      const descriptor = { id: weapon.weaponId, name: weapon.weaponName };
      const hydrated = buildWeaponAttackAttackerToHitState(
        selected.state,
        selected.unit.gunnery,
        descriptor,
        targetUnitId,
      );
      const environmental = buildEnvironmentalAttackModifiers({
        environmentalConditions: session.config.environmentalConditions,
        weapon: descriptor,
        attackerUnit: selected.state,
        targetUnit,
      });
      return {
        ...hydrated,
        damageModifiers: combineAttackModifiers(hydrated.damageModifiers, [
          ...environmental,
          ...boardNarcPodModifiers(
            session.currentState.units,
            selected.state.id,
            targetUnitId,
            descriptor,
            {
              isIndirect: isIndirectFire,
              optionalRules: session.config.optionalRules,
            },
          ),
        ]),
      };
    },
    semiGuidedTagContext: (weapon) => ({
      isSemiGuided: loadedSemiGuided(selected.state.ammoState, {
        id: weapon.weaponId,
        name: weapon.weaponName,
      }),
      targetTagDesignated: targetUnit.tagDesignated,
      isIndirectFire,
      indirectFirePenalty: indirectFirePenalty ?? 0,
    }),
  };
}
