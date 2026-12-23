import type {
  IEnvironmentalConditions,
  IGameSession,
  IGameUnit,
  IHexCoordinate,
  IHexGrid,
  IMovementRangeHex,
  IUnitToken,
  IWeaponStatus,
} from '@/types/gameplay';
import type {
  PhysicalAttackLimb,
  PhysicalAttackType,
} from '@/utils/gameplay/physicalAttacks/types';
import type { ITacticalMapProjectionFrame } from '@/utils/gameplay/tacticalMapProjection';

import { buildPhysicalAttackOptionsByTargetId } from '@/lib/battle-session/planning/physicalAttackOptions';
import { GamePhase } from '@/types/gameplay';
import { deriveCombatRangeHexes } from '@/utils/gameplay/combatProjection';
import {
  combatProjectionStateInputs,
  combatStateForProjection,
} from '@/utils/gameplay/combatProjection.state';
import { selectCombatProjectionWeapons } from '@/utils/gameplay/combatProjection.weaponSelection';
import { coordToKey } from '@/utils/gameplay/hexMath';
import { viewerKnownCombatState } from '@/utils/gameplay/viewerTokenVisibility';

import type { ICommandPreviewInputs } from './TacticalActionDock';

import { visibleUnitIds, viewerKnownTokenPosition } from './fogVisibility';
import { generateHexesInRadius } from './HexMapDisplay/renderHelpers';

export interface IBuildCommandPreviewInputsParams {
  readonly currentState: IGameSession['currentState'];
  readonly events?: IGameSession['events'];
  readonly physicalAttackOptionsByTargetId?: ReturnType<
    typeof buildPhysicalAttackOptionsByTargetId
  >;
  readonly selectedUnitId: string | null;
  readonly activeTargetId: string | null;
  readonly tokens: readonly IUnitToken[];
  readonly unitBindings: readonly IGameUnit[];
  readonly mapRadius: number;
  readonly grid: IHexGrid | null;
  readonly unitWeapons: Record<string, readonly IWeaponStatus[]>;
  readonly selectedWeaponIds?: readonly string[];
  readonly hitChance: number | null | undefined;
  readonly optionalRules?: readonly string[];
  readonly environmentalConditions?: IEnvironmentalConditions;
  readonly physicalAttackTargetId?: string | null;
  readonly physicalAttackType?: PhysicalAttackType | null;
  readonly physicalAttackLimb?: PhysicalAttackLimb | null;
  readonly hoveredHex?: IHexCoordinate | null;
  readonly movementInfo?: IMovementRangeHex;
  readonly highlightPath?: readonly IHexCoordinate[];
  readonly hoverMpCost?: number;
  readonly hoverUnreachable?: boolean;
  readonly tacticalProjectionFrame?: ITacticalMapProjectionFrame;
}

function buildCombatProjectionByTargetId(
  projections: readonly NonNullable<ICommandPreviewInputs['combatInfo']>[],
): Readonly<Record<string, NonNullable<ICommandPreviewInputs['combatInfo']>>> {
  const byTargetId: Record<
    string,
    NonNullable<ICommandPreviewInputs['combatInfo']>
  > = {};
  for (const projection of projections) {
    for (const targetId of projection.targetUnitIds) {
      byTargetId[targetId] = projection;
    }
  }
  return byTargetId;
}

function buildBaseCommandPreviewInputs({
  selectedUnitId,
  unitWeapons,
  hitChance,
  movementInfo,
  hoveredHex,
  tacticalProjectionFrame,
  highlightPath,
  hoverMpCost,
  hoverUnreachable,
}: Pick<
  IBuildCommandPreviewInputsParams,
  | 'selectedUnitId'
  | 'unitWeapons'
  | 'hitChance'
  | 'movementInfo'
  | 'hoveredHex'
  | 'tacticalProjectionFrame'
  | 'highlightPath'
  | 'hoverMpCost'
  | 'hoverUnreachable'
>): ICommandPreviewInputs {
  const weaponStatuses = selectedUnitId
    ? (unitWeapons[selectedUnitId] ?? [])
    : undefined;
  const sharedMovementInfo =
    movementInfo ??
    movementProjectionFromFrame(tacticalProjectionFrame, hoveredHex);

  return {
    weaponStatuses,
    hitChance,
    ...(sharedMovementInfo ? { movementInfo: sharedMovementInfo } : {}),
    ...(highlightPath ? { highlightPath } : {}),
    ...(hoverMpCost !== undefined ? { hoverMpCost } : {}),
    ...(hoverUnreachable !== undefined ? { hoverUnreachable } : {}),
  };
}

function buildPhysicalAttackPreviewInputs(
  params: IBuildCommandPreviewInputsParams,
  baseInputs: ICommandPreviewInputs,
): ICommandPreviewInputs {
  const {
    currentState,
    selectedUnitId,
    unitBindings,
    grid,
    optionalRules,
    physicalAttackTargetId,
    physicalAttackType,
    physicalAttackLimb,
  } = params;
  const visible = visibleUnitIds(params.tokens);
  if (!physicalAttackTargetId || !visible.has(physicalAttackTargetId))
    return baseInputs;
  const byTarget =
    params.physicalAttackOptionsByTargetId ??
    buildPhysicalAttackOptionsByTargetId({
      currentState,
      unitBindings,
      selectedUnitId,
      optionalRules,
      combatGrid: grid,
      unitWeapons: params.unitWeapons,
      events: params.events,
      isTargetHidden: (id) => !visible.has(id),
    });
  const physicalOptions = byTarget[physicalAttackTargetId ?? ''] ?? [];
  const physicalAttackOption =
    physicalOptions.find(
      (option) =>
        option.attackType === physicalAttackType &&
        (physicalAttackLimb === undefined ||
          physicalAttackLimb === null ||
          option.limb === physicalAttackLimb),
    ) ??
    physicalOptions.find((option) => option.attackType === physicalAttackType);

  return {
    ...baseInputs,
    physicalTargetUnitId: physicalAttackTargetId ?? undefined,
    physicalAttackType: physicalAttackType ?? undefined,
    physicalAttackLimb,
    ...(physicalAttackOption ? { physicalAttackOption } : {}),
  };
}

function buildWeaponAttackPreviewInputs(
  params: IBuildCommandPreviewInputsParams,
  baseInputs: ICommandPreviewInputs,
): ICommandPreviewInputs {
  const {
    currentState,
    selectedUnitId,
    activeTargetId,
    tokens,
    mapRadius,
    grid,
    unitWeapons,
    selectedWeaponIds,
    optionalRules,
    environmentalConditions,
    hoveredHex,
    tacticalProjectionFrame,
  } = params;
  if (tacticalProjectionFrame) {
    return buildWeaponAttackPreviewInputsFromProjections({
      activeTargetId,
      tokens,
      hoveredHex,
      projections: combatProjectionsFromFrame(tacticalProjectionFrame),
      baseInputs,
    });
  }

  const weaponStatuses = selectedUnitId
    ? (unitWeapons[selectedUnitId] ?? [])
    : undefined;
  const projectedWeaponStatuses = selectCombatProjectionWeapons(
    weaponStatuses ?? [],
    selectedWeaponIds,
  );
  const attacker = tokens.find((token) => token.unitId === selectedUnitId);
  if (!attacker || !grid || !selectedUnitId) return baseInputs;

  const projections = deriveCombatRangeHexes({
    attacker,
    targetUnitId: activeTargetId,
    hexes: generateHexesInRadius(mapRadius),
    grid,
    tokens,
    weapons: projectedWeaponStatuses,
    ...combatProjectionStateInputs(currentState, params.events),
    // View-only: LOS blockers and units come from what the viewer can see,
    // the same units as the map's projection frame.
    combatState: combatStateForProjection(
      viewerKnownCombatState(currentState, tokens),
    ),
    optionalRules,
    environmentalConditions,
  });

  return buildWeaponAttackPreviewInputsFromProjections({
    activeTargetId,
    tokens,
    hoveredHex,
    projections,
    baseInputs,
  });
}

function buildWeaponAttackPreviewInputsFromProjections({
  activeTargetId,
  tokens,
  hoveredHex,
  projections,
  baseInputs,
}: {
  readonly activeTargetId: string | null;
  readonly tokens: readonly IUnitToken[];
  readonly hoveredHex?: IHexCoordinate | null;
  readonly projections: readonly NonNullable<
    ICommandPreviewInputs['combatInfo']
  >[];
  readonly baseInputs: ICommandPreviewInputs;
}): ICommandPreviewInputs {
  const target = activeTargetId
    ? tokens.find((token) => token.unitId === activeTargetId)
    : undefined;
  const targetPosition = viewerKnownTokenPosition(target);
  const targetKey = targetPosition ? coordToKey(targetPosition) : null;
  const hoveredKey = hoveredHex ? coordToKey(hoveredHex) : null;
  const targetCombatInfo = activeTargetId
    ? projections.find(
        (projection) =>
          projection.targetUnitIds.includes(activeTargetId) ||
          projection.validTargetUnitIds.includes(activeTargetId) ||
          (targetKey !== null && coordToKey(projection.hex) === targetKey),
      )
    : undefined;
  const hoverCombatInfo =
    !targetCombatInfo && hoveredKey
      ? projections.find(
          (projection) => coordToKey(projection.hex) === hoveredKey,
        )
      : undefined;
  const combatInfo = targetCombatInfo ?? hoverCombatInfo;
  const combatInfoByTargetId = buildCombatProjectionByTargetId(projections);

  return { ...baseInputs, combatInfo, combatInfoByTargetId };
}

function movementProjectionFromFrame(
  frame: ITacticalMapProjectionFrame | undefined,
  hoveredHex: IHexCoordinate | null | undefined,
): IMovementRangeHex | undefined {
  if (!frame || !hoveredHex) return undefined;
  return frame.lookup.get(coordToKey(hoveredHex))?.movement;
}

function combatProjectionsFromFrame(
  frame: ITacticalMapProjectionFrame,
): readonly NonNullable<ICommandPreviewInputs['combatInfo']>[] {
  const projections: NonNullable<ICommandPreviewInputs['combatInfo']>[] = [];
  frame.lookup.forEach((projection) => {
    if (projection.combat) projections.push(projection.combat);
  });
  return projections;
}

export function buildCommandPreviewInputs(
  params: IBuildCommandPreviewInputsParams,
): ICommandPreviewInputs {
  const {
    currentState,
    selectedUnitId,
    activeTargetId,
    physicalAttackTargetId,
    physicalAttackType,
    hoveredHex,
  } = params;
  const baseInputs = buildBaseCommandPreviewInputs(params);

  if (
    currentState.phase === GamePhase.PhysicalAttack &&
    selectedUnitId &&
    physicalAttackTargetId &&
    physicalAttackType
  ) {
    return buildPhysicalAttackPreviewInputs(params, baseInputs);
  }

  if (
    currentState.phase !== GamePhase.WeaponAttack ||
    !selectedUnitId ||
    (!activeTargetId && !hoveredHex)
  ) {
    return baseInputs;
  }

  return buildWeaponAttackPreviewInputs(params, baseInputs);
}
