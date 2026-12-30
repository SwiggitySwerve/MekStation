import React from 'react';

import type { IHexCoordinate } from '@/types/gameplay';
import type {
  ITacticalMapHexProjection,
  ITacticalMapProjectionSourceReference,
  TacticalMapCombatProjectionStatus,
  TacticalMapHexProjectionIntent,
  TacticalMapHexProjectionStatus,
  TacticalMapMovementHazardProjectionStatus,
  TacticalMapMovementCostProjectionStatus,
  TacticalMapMovementProjectionStatus,
} from '@/utils/gameplay/tacticalMapProjection';

import { formatTacticalProjectionSourceLabels } from '@/utils/gameplay/tacticalMapProjection';

import type { ILabelRect } from '../tabletop/labelTypes';

import { hasLegacyAttackRangeSource } from './HexCell.overlayModel';
import {
  formatOptionalRuleReferences,
  formatOptionalSourceReferences,
} from './HexCell.renderLabels';

function formatProjectionStatusLabel(
  status: TacticalMapHexProjectionStatus | undefined,
  combatStatus: TacticalMapCombatProjectionStatus | undefined,
  movementCostStatus: TacticalMapMovementCostProjectionStatus | undefined,
  movementHazardStatus: TacticalMapMovementHazardProjectionStatus | undefined,
  sourceReferences:
    | readonly ITacticalMapProjectionSourceReference[]
    | undefined,
): string | null {
  switch (status) {
    case 'legal':
      if (movementHazardStatus === 'represented-minefield') return 'HAZ';
      return movementCostStatus === 'costly' ? 'CST' : null;
    case 'mixed':
      return 'MIX';
    case 'blocked':
      return 'BLK';
    case 'neutral':
      return combatStatus === 'range-only' &&
        hasLegacyAttackRangeSource(sourceReferences)
        ? 'RNG'
        : null;
    default:
      return null;
  }
}

interface ProjectionStatusFields {
  readonly status?: TacticalMapHexProjectionStatus;
  readonly intent?: TacticalMapHexProjectionIntent;
  readonly movementStatus?: TacticalMapMovementProjectionStatus;
  readonly movementCostStatus?: TacticalMapMovementCostProjectionStatus;
  readonly movementCostReasons?: readonly string[];
  readonly movementHazardStatus?: TacticalMapMovementHazardProjectionStatus;
  readonly movementHazardReasons?: readonly string[];
  readonly combatStatus?: TacticalMapCombatProjectionStatus;
  readonly blockedReasons?: readonly string[];
  readonly sourceReferences?: readonly ITacticalMapProjectionSourceReference[];
  readonly explanation?: string;
}

function formatProjectionStatusTitle({
  status,
  intent,
  movementStatus,
  movementCostStatus,
  movementCostReasons,
  movementHazardStatus,
  movementHazardReasons,
  combatStatus,
  blockedReasons,
  sourceReferences,
  explanation,
}: ProjectionStatusFields & {
  readonly status: TacticalMapHexProjectionStatus;
}): string {
  const statusLabel =
    status === 'mixed'
      ? 'Mixed tactical projection'
      : status === 'blocked'
        ? 'Blocked tactical projection'
        : movementHazardStatus === 'represented-minefield'
          ? 'Hazard legal movement projection'
          : movementCostStatus === 'costly'
            ? 'Costly legal movement projection'
            : 'Range-only tactical projection';
  const parts = [statusLabel];
  if (intent) parts.push(`intent ${intent}`);
  if (movementStatus) parts.push(`movement ${movementStatus}`);
  if (movementCostStatus) parts.push(`movement cost ${movementCostStatus}`);
  if (movementCostReasons?.length)
    parts.push(`cost ${movementCostReasons.join('; ')}`);
  if (movementHazardStatus)
    parts.push(`movement hazard ${movementHazardStatus}`);
  if (movementHazardReasons?.length)
    parts.push(`hazard ${movementHazardReasons.join('; ')}`);
  if (combatStatus) parts.push(`combat ${combatStatus}`);
  if (blockedReasons?.length)
    parts.push(`blocked ${blockedReasons.join('; ')}`);
  if (sourceReferences?.length)
    parts.push(
      `sources ${formatTacticalProjectionSourceLabels(sourceReferences)}`,
    );
  if (explanation) parts.push(explanation);
  return parts.join('; ');
}

export type ProjectionBadgeFacts = Partial<
  Pick<
    ITacticalMapHexProjection,
    | 'status'
    | 'movementStatus'
    | 'combatStatus'
    | 'movementCostStatus'
    | 'movementHazardStatus'
    | 'sourceReferences'
  >
>;

/** Upright world units, shared by the painted badge and tabletop label layout. */
export function projectionBadgeLayout(
  {
    status,
    movementStatus,
    combatStatus,
    movementCostStatus,
    movementHazardStatus,
    sourceReferences,
  }: ProjectionBadgeFacts,
  x: number,
  y: number,
  compact: boolean,
): { readonly label: string; readonly rect: ILabelRect } | null {
  const label = formatProjectionStatusLabel(
    status,
    combatStatus,
    movementCostStatus,
    movementHazardStatus,
    sourceReferences,
  );
  if (!label || (compact && (label === 'CST' || label === 'RNG'))) return null;
  const blockedMove = movementStatus === 'blocked';
  const width = Math.max(28, label.length * 6 + 10);
  return {
    label,
    rect: {
      x: x - (blockedMove ? width / 2 : 40),
      y: y - (blockedMove ? 13 : 21),
      width,
      height: 12,
    },
  };
}

export function ProjectionStatusBadge(
  props: {
    readonly compact?: boolean;
    readonly x: number;
    readonly y: number;
    readonly hex: IHexCoordinate;
  } & ProjectionStatusFields,
): React.ReactElement | null {
  const {
    compact = false,
    x,
    y,
    hex,
    status,
    intent,
    movementStatus,
    movementCostStatus,
    movementCostReasons,
    movementHazardStatus,
    movementHazardReasons,
    combatStatus,
    blockedReasons,
    sourceReferences,
    explanation,
  } = props;
  const badge = projectionBadgeLayout(props, x, y, compact);
  if (!status || !badge) return null;
  const { label, rect } = badge;

  const title = formatProjectionStatusTitle({ ...props, status });
  const fill =
    status === 'mixed'
      ? '#92400e'
      : status === 'blocked'
        ? '#7f1d1d'
        : '#334155';

  return (
    <g
      pointerEvents="none"
      data-testid={`hex-projection-status-badge-${hex.q}-${hex.r}`}
      aria-label={title}
      data-projection-status-badge-status={status}
      data-projection-status-badge-intent={intent}
      data-projection-status-badge-movement-status={movementStatus}
      data-projection-status-badge-movement-cost-status={movementCostStatus}
      data-projection-status-badge-movement-cost-reasons={
        movementCostReasons && movementCostReasons.length > 0
          ? movementCostReasons.join('|')
          : undefined
      }
      data-projection-status-badge-movement-hazard-status={movementHazardStatus}
      data-projection-status-badge-movement-hazard-reasons={
        movementHazardReasons && movementHazardReasons.length > 0
          ? movementHazardReasons.join('|')
          : undefined
      }
      data-projection-status-badge-combat-status={combatStatus}
      data-projection-status-badge-reasons={blockedReasons?.join('|')}
      data-projection-status-badge-sources={formatOptionalSourceReferences(
        sourceReferences,
      )}
      data-projection-status-badge-rule-refs={formatOptionalRuleReferences(
        sourceReferences,
      )}
      data-projection-status-badge-explanation={explanation}
    >
      <title>{title}</title>
      <rect
        {...rect}
        rx={3}
        fill={fill}
        opacity={0.94}
        stroke="#f8fafc"
        strokeOpacity={0.55}
        strokeWidth={0.75}
      />
      <text
        x={rect.x + rect.width / 2}
        y={rect.y + 9}
        textAnchor="middle"
        fontSize={8}
        fontWeight="bold"
        fill="#fff7ed"
      >
        {label}
      </text>
    </g>
  );
}
