import type {
  IAttackPlan,
  IPlannedMovement,
} from '@/stores/useGameplayStore.combatFlowTypes';
import type { ISelectedUnitProjection } from '@/stores/useGameplayStore.selectors';
import type {
  ICombatRangeHex,
  IAttackerState,
  IGameSession,
  IHexGrid,
  IHexCoordinate,
  ITargetState,
  IUnitToken,
  IWeaponStatus,
  WeaponFireMode,
} from '@/types/gameplay';
import type { IWeapon } from '@/types/gameplay/CombatWeaponTypes';
import type {
  IForecastInput,
  IToHitForecastOptions,
} from '@/utils/gameplay/toHit/forecast';

import { unitStateToToken } from '@/lib/battle-session/unitStateToToken';
import { MovementType } from '@/types/gameplay';
import { deriveCombatRangeHexes } from '@/utils/gameplay/combatProjection';
import { buildEnvironmentalAttackModifiers } from '@/utils/gameplay/combatProjection.conditions';
import {
  combatProjectionStateInputs,
  combatStateForProjection,
} from '@/utils/gameplay/combatProjection.state';
import { selectCombatProjectionWeapons } from '@/utils/gameplay/combatProjection.weaponSelection';
import { boardINarcHomingModifiers } from '@/utils/gameplay/designatorMarkers';
import {
  getECMProtectedFlag,
  electronicWarfareFromUnits,
} from '@/utils/gameplay/electronicWarfare';
import { loadedSemiGuided } from '@/utils/gameplay/indirectFireSemiGuided';
import { recordedSessionGrid } from '@/utils/gameplay/sessionTerrain';
import { weaponToForecastInput } from '@/utils/gameplay/toHit/forecast';
import {
  buildWeaponAttackAttackerToHitState,
  buildWeaponAttackTargetToHitState,
  combineAttackModifiers,
} from '@/utils/gameplay/toHit/stateHydration';
import { c3TargetingForAttack } from '@/utils/gameplay/weaponAttackRange';

import { viewerKnownCombatState } from './fogVisibility';

interface MovementPlanMetrics {
  readonly movementType: MovementType;
  readonly mpCost: number;
  readonly jumpHexes?: number;
}

interface AttackTargetProjectionInput {
  readonly selected: ISelectedUnitProjection | null;
  readonly targetUnitId: string | null;
  readonly session: IGameSession | null;
  readonly grid: IHexGrid | null;
  readonly unitWeaponStatuses: readonly IWeaponStatus[];
  readonly selectedWeaponIds?: readonly string[];
  readonly combatProjectionByTargetId?: Readonly<
    Record<string, ICombatRangeHex>
  >;
  /**
   * The viewer's map tokens. When given, the fallback projection reads only
   * the units the viewer can see (`viewerKnownCombatState`), the same units
   * as the map's projection frame. Omitted means a full-information view.
   */
  readonly viewerTokens?: readonly IUnitToken[];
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
  return !sameHex(plannedMovement.destination, selected.state.position);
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

export function selectedWeaponModesForUnit(
  weaponModesByUnitId: Record<string, Readonly<Record<string, WeaponFireMode>>>,
  selected: ISelectedUnitProjection | null,
): Readonly<Record<string, WeaponFireMode>> {
  if (!selected) return {};
  return weaponModesByUnitId[selected.id] ?? {};
}

export function combatProjectionForAttackTarget({
  selected,
  targetUnitId,
  session,
  grid,
  unitWeaponStatuses,
  selectedWeaponIds,
  combatProjectionByTargetId,
  viewerTokens,
}: AttackTargetProjectionInput): ICombatRangeHex | null {
  if (!targetUnitId) return null;

  const lookupProjection = combatProjectionByTargetId?.[targetUnitId];
  if (lookupProjection) return lookupProjection;

  if (!selected || !session) return null;
  const board = grid ?? recordedSessionGrid(session);
  if (!board) return null;

  // View-only: LOS blockers and units come from what the viewer can see.
  const viewState = viewerTokens
    ? viewerKnownCombatState(session.currentState, viewerTokens)
    : session.currentState;
  const targetState = viewState.units[targetUnitId];
  if (!targetState) return null;

  const tokens = buildCombatProjectionTokens({
    selectedUnitId: selected.id,
    targetUnitId,
    session,
    units: viewState.units,
  });
  const attacker = tokens.find((token) => token.unitId === selected.id);
  if (!attacker) return null;

  return (
    deriveCombatRangeHexes({
      attacker,
      targetUnitId,
      hexes: [targetState.position as IHexCoordinate],
      grid: board,
      tokens,
      weapons: selectCombatProjectionWeapons(
        unitWeaponStatuses,
        selectedWeaponIds,
      ),
      ...combatProjectionStateInputs(session.currentState, session.events),
      combatState: combatStateForProjection(viewState),
      optionalRules: session.config.optionalRules,
      environmentalConditions: session.config.environmentalConditions,
    })[0] ?? null
  );
}

export function rangeToAttackTarget(
  input: AttackTargetProjectionInput,
): number {
  return combatProjectionForAttackTarget(input)?.distance ?? 0;
}

export function attackerStateForSelected(
  selected: ISelectedUnitProjection | null,
  weapon?: Pick<IForecastInput, 'weaponId' | 'weaponName'>,
): IAttackerState | null {
  if (!selected) return null;

  return buildWeaponAttackAttackerToHitState(
    selected.state,
    selected.unit.gunnery,
    weapon
      ? {
          id: weapon.weaponId,
          name: weapon.weaponName,
        }
      : undefined,
    undefined,
  );
}

export function targetStateForAttackPlan(
  targetUnitId: string | null,
  session: IGameSession | null,
  targetPartialCover = false,
): ITargetState | null {
  if (!targetUnitId || !session) return null;

  const targetState = session.currentState.units[targetUnitId];
  if (!targetState) return null;

  return buildWeaponAttackTargetToHitState(targetState, targetPartialCover);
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
  // Read from the units the viewer knows, so a hidden enemy's ECM suite is not
  // given away by the preview.
  const targetEcmProtected = getECMProtectedFlag(
    selected.state.position,
    selected.state.side as string,
    selected.id,
    targetUnit.position,
    targetUnit.side as string,
    targetUnitId,
    electronicWarfareFromUnits(viewState.units),
  );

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
          ...boardINarcHomingModifiers(
            session.currentState.units,
            selected.state.id,
            targetUnitId,
            descriptor,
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
      targetEcmProtected,
      isIndirectFire,
      indirectFirePenalty: indirectFirePenalty ?? 0,
    }),
  };
}

export function forecastWeaponsForPlan(
  weapons: readonly IWeapon[],
  attackPlan: IAttackPlan,
): readonly IForecastInput[] {
  return weapons
    .filter((weapon) => attackPlan.selectedWeapons.includes(weapon.id))
    .map(weaponToForecastInput);
}

function sameHex(a: IHexCoordinate, b: IHexCoordinate): boolean {
  return a.q === b.q && a.r === b.r;
}

function buildCombatProjectionTokens({
  selectedUnitId,
  targetUnitId,
  session,
  units,
}: {
  readonly selectedUnitId: string;
  readonly targetUnitId: string;
  readonly session: IGameSession;
  readonly units: IGameSession['currentState']['units'];
}): readonly IUnitToken[] {
  return Object.entries(units).map(([unitId, state]) => {
    const unit = session.units.find((candidate) => candidate.id === unitId);
    return unitStateToToken(
      unitId,
      state,
      {
        name: unit?.name ?? unitId,
        side: unit?.side ?? state.side,
        unitType: unit?.unitType,
      },
      {
        isSelected: unitId === selectedUnitId,
        isActiveTarget: unitId === targetUnitId,
        isValidTarget: unitId === targetUnitId,
      },
    );
  });
}
