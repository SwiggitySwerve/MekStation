import type {
  IGameEvent,
  IGameSession,
  IHexGrid,
  IUnitGameState,
  IWeaponStatus,
} from '@/types/gameplay';
import type { IPhysicalAttackOption } from '@/utils/gameplay/physicalAttacks/types';

import { selectPhysicalWeaponUsage } from '@/lib/battle-session/planning/selectPhysicalWeaponUsage';
import { GamePhase, MovementType } from '@/types/gameplay';
import { isSmallUnit } from '@/utils/gameplay/infantry/identity';
import { buildPhysicalElevationContext } from '@/utils/gameplay/physicalAttacks/elevation';
import { getEligiblePhysicalAttacks } from '@/utils/gameplay/physicalAttacks/eligibility';
import { buildPhysicalTerrainContext } from '@/utils/gameplay/physicalAttacks/terrain';

interface BuildPhysicalAttackOptionsParams {
  readonly currentState: IGameSession['currentState'];
  readonly unitBindings: IGameSession['units'];
  readonly selectedUnitId: string | null;
  readonly optionalRules?: readonly string[];
  readonly combatGrid: IHexGrid | null;
  readonly unitWeapons?: Readonly<Record<string, readonly IWeaponStatus[]>>;
  readonly events?: readonly IGameEvent[];
  /**
   * Engine tonnage per unit (`buildInteractiveSessionUnitMaps`). When given,
   * the attacker uses its entry and a target without one gets no tonnage,
   * as in the engine's physical command. Omitted: the 65-ton stand-in.
   */
  readonly tonnageByUnitId?: ReadonlyMap<string, number>;
  /**
   * The viewer's fog rule (`isUnitHiddenFromViewer`). Targets it hides get no
   * entry, so no option, marker or preview is derived from their live state.
   * Omitted means a full-information view.
   */
  readonly isTargetHidden?: (unitId: string) => boolean;
  /** The attacker's engine jump MP, which limits a DFA on a flying target. */
  readonly attackerJumpMP?: number;
}

/** Infantry's leg and swarm attacks are orders of the weapon phase. */
export function hasPhysicalOrders(
  phase: GamePhase,
  unit: Pick<IUnitGameState, 'combatState'> | undefined,
): boolean {
  return (
    phase === GamePhase.PhysicalAttack ||
    (phase === GamePhase.WeaponAttack && !!unit && isSmallUnit(unit))
  );
}

export function buildPhysicalAttackOptionsByTargetId({
  currentState,
  unitBindings,
  selectedUnitId,
  optionalRules,
  combatGrid,
  unitWeapons,
  events,
  tonnageByUnitId,
  isTargetHidden,
  attackerJumpMP,
}: BuildPhysicalAttackOptionsParams): Readonly<
  Record<string, readonly IPhysicalAttackOption[]>
> {
  if (!selectedUnitId) return {};

  const attackerState = currentState.units[selectedUnitId] ?? null;
  const attackerBinding = unitBindings.find(
    (unit) => unit.id === selectedUnitId,
  );
  if (!attackerState || !hasPhysicalOrders(currentState.phase, attackerState)) {
    return {};
  }
  const { eligibility: eligibilityWeaponUsage } = selectPhysicalWeaponUsage(
    { id: selectedUnitId, state: attackerState },
    { currentState, events },
    unitWeapons?.[selectedUnitId],
  );

  return Object.entries(currentState.units)
    .filter(([, targetState]) => targetState.side !== attackerState.side)
    .filter(([, targetState]) => !targetState.destroyed)
    .filter(([targetId]) => !isTargetHidden?.(targetId))
    .reduce<Record<string, readonly IPhysicalAttackOption[]>>(
      (byTargetId, [targetId, targetState]) => {
        const targetBinding = unitBindings.find((unit) => unit.id === targetId);
        byTargetId[targetId] = getEligiblePhysicalAttacks(
          attackerState,
          targetState,
          {
            attackerTonnage: tonnageByUnitId?.get(selectedUnitId) ?? 65,
            attackerPilotingSkill:
              attackerState.piloting ?? attackerBinding?.piloting ?? 5,
            targetTonnage: tonnageByUnitId ? tonnageByUnitId.get(targetId) : 65,
            attackerUnitType: attackerBinding?.unitType,
            attackerMovementMode: attackerBinding?.movementMode,
            optionalRules,
            attackerJumpMP,
            targetUnitType: targetBinding?.unitType,
            ...eligibilityWeaponUsage,
            attackerRanThisTurn:
              attackerState.movementThisTurn === MovementType.Run,
            attackerJumpedThisTurn:
              attackerState.movementThisTurn === MovementType.Jump,
            elevationContext: buildElevationContext(
              attackerState,
              targetState,
              combatGrid,
              targetBinding,
            ),
            terrainContext: buildTerrainContext(
              attackerState,
              targetState,
              combatGrid,
            ),
          },
          currentState,
        );
        return byTargetId;
      },
      {},
    );
}

export function physicalOptionsByTarget(
  session: IGameSession,
  tonnageByUnitId: ReadonlyMap<string, number>,
  attackerId: string,
  grid: IHexGrid,
  isTargetHidden?: (unitId: string) => boolean,
  attackerJumpMP?: number,
): Readonly<Record<string, readonly IPhysicalAttackOption[]>> {
  return buildPhysicalAttackOptionsByTargetId({
    currentState: session.currentState,
    unitBindings: session.units,
    selectedUnitId: attackerId,
    optionalRules: session.config.optionalRules,
    combatGrid: grid,
    events: session.events,
    tonnageByUnitId,
    isTargetHidden,
    attackerJumpMP,
  });
}

export function legalPhysicalOptions(
  options: readonly IPhysicalAttackOption[] | undefined,
): readonly IPhysicalAttackOption[] {
  return (options ?? []).filter(
    (option) => option.toHit.allowed && option.restrictionsFailed.length === 0,
  );
}

export function deriveValidPhysicalTargetIds(
  optionsByTargetId: Readonly<Record<string, readonly IPhysicalAttackOption[]>>,
): string[] {
  return Object.entries(optionsByTargetId)
    .filter(([, options]) => legalPhysicalOptions(options).length > 0)
    .map(([unitId]) => unitId);
}

function buildElevationContext(
  attackerState: IGameSession['currentState']['units'][string],
  targetState: IGameSession['currentState']['units'][string],
  combatGrid: IHexGrid | null,
  targetBinding: IGameSession['units'][number] | undefined,
): ReturnType<typeof buildPhysicalElevationContext> | undefined {
  if (!combatGrid) return undefined;
  return buildPhysicalElevationContext(attackerState, targetState, combatGrid, {
    targetUnit: targetBinding,
  });
}

function buildTerrainContext(
  attackerState: IGameSession['currentState']['units'][string],
  targetState: IGameSession['currentState']['units'][string],
  combatGrid: IHexGrid | null,
): ReturnType<typeof buildPhysicalTerrainContext> | undefined {
  if (!combatGrid) return undefined;
  return buildPhysicalTerrainContext(attackerState, targetState, combatGrid);
}
