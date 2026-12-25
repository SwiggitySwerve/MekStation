import type { buildPhysicalAttackOptionsByTargetId } from '@/lib/battle-session/planning/physicalAttackOptions';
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
  PhysicalOrderLimb,
  PhysicalAttackType,
} from '@/utils/gameplay/physicalAttacks/types';
import type { ITacticalMapProjectionFrame } from '@/utils/gameplay/tacticalMapProjection';

import { GamePhase } from '@/types/gameplay';
import { coordToKey } from '@/utils/gameplay/hexMath';

import type { ICommandPreviewInputs } from './TacticalActionDock';

import { visibleUnitIds, viewerKnownTokenPosition } from './fogVisibility';

/**
 * `events`, `unitBindings`, `mapRadius`, `grid`, `selectedWeaponIds`,
 * `optionalRules` and `environmentalConditions` are not read: the projection
 * frame and the option map the caller passes are already built from them.
 */
export interface IBuildCommandPreviewInputsParams {
  readonly currentState: IGameSession['currentState'];
  readonly events?: IGameSession['events'];
  readonly physicalAttackOptionsByTargetId: ReturnType<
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
  readonly physicalAttackLimb?: PhysicalOrderLimb | null;
  readonly hoveredHex?: IHexCoordinate | null;
  readonly movementInfo?: IMovementRangeHex;
  readonly highlightPath?: readonly IHexCoordinate[];
  readonly hoverMpCost?: number;
  readonly hoverUnreachable?: boolean;
  readonly tacticalProjectionFrame: ITacticalMapProjectionFrame;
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
  const { physicalAttackTargetId, physicalAttackType, physicalAttackLimb } =
    params;
  const visible = visibleUnitIds(params.tokens);
  if (!physicalAttackTargetId || !visible.has(physicalAttackTargetId))
    return baseInputs;
  const physicalOptions =
    params.physicalAttackOptionsByTargetId[physicalAttackTargetId] ?? [];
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
  {
    activeTargetId,
    tokens,
    hoveredHex,
    tacticalProjectionFrame,
  }: IBuildCommandPreviewInputsParams,
  baseInputs: ICommandPreviewInputs,
): ICommandPreviewInputs {
  const projections = combatProjectionsFromFrame(tacticalProjectionFrame);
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
  frame: ITacticalMapProjectionFrame,
  hoveredHex: IHexCoordinate | null | undefined,
): IMovementRangeHex | undefined {
  if (!hoveredHex) return undefined;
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
