import React from 'react';

import type { IMovementRangeHex } from '@/types/gameplay';

import { formatSignedCost } from '@/utils/gameplay/tacticalMapProjection.movementFormatting';

import {
  HexCellSvgTextBadge,
  type MovementProjectionBadgeProps,
} from './HexCell.badgePrimitives';
import { movementCostBreakdownParts } from './HexCell.movementOptionSummaries';
import {
  formatMovementModeTitle,
  formatMovementReachBadgeLabel,
  useCompactMovementChip,
} from './HexCell.movementReachBadge';
import {
  movementProjectionSourceMetadata,
  tacticalProjectionDataAttributes,
} from './HexMapDisplay.tacticalProjectionAttributes';
import { useCompactTabletop } from './TabletopContext';

function formatPathPreviewTitle(
  movementInfo: IMovementRangeHex | undefined,
  hoverMpCost: number,
): string {
  if (!movementInfo) return `Movement path preview: ${hoverMpCost} MP`;

  const details = [
    `${formatMovementModeTitle({ ...movementInfo, mpCost: hoverMpCost })} path preview: ${hoverMpCost} MP`,
    ...movementCostBreakdownParts(movementInfo),
  ];
  if (movementInfo.heatGenerated !== undefined) {
    details.push(`heat ${formatSignedCost(movementInfo.heatGenerated)}`);
  }

  return details.join('; ');
}

export function MovementHoverCostBadge({
  x,
  y,
  hex,
  hoverMpCost,
  movementInfo,
  projectionExplanation,
  sourceReferences,
}: MovementProjectionBadgeProps & {
  readonly hoverMpCost?: number;
}): React.ReactElement | null {
  const compact = useCompactTabletop();
  const activeMovementInfo =
    movementInfo && hoverMpCost !== undefined
      ? {
          ...movementInfo,
          movementModeOptions: undefined,
          mpCost: hoverMpCost,
        }
      : undefined;
  const chip = useCompactMovementChip(
    compact ? activeMovementInfo : undefined,
    x,
    y,
  );
  if (hoverMpCost === undefined || (compact && !chip)) return null;
  const label = chip
    ? chip.label
    : activeMovementInfo
      ? formatMovementReachBadgeLabel(activeMovementInfo)
      : `${hoverMpCost}MP`;
  const title = formatPathPreviewTitle(movementInfo, hoverMpCost);
  const width = chip?.rect.width ?? Math.max(34, label.length * 5.6 + 10);
  const source = movementProjectionSourceMetadata(sourceReferences);

  return (
    <HexCellSvgTextBadge
      title={title}
      label={label}
      testId={`hex-mp-badge-${hex.q}-${hex.r}`}
      dataAttributes={{
        ...tacticalProjectionDataAttributes(source),
        'data-hover-mp-cost': hoverMpCost,
        'data-movement-badge-type': movementInfo?.movementType,
        'data-movement-badge-mode': movementInfo?.movementMode,
        'data-movement-badge-terrain-cost': movementInfo?.terrainCost,
        'data-movement-badge-turning-cost': movementInfo?.turningCost,
        'data-movement-badge-elevation-delta': movementInfo?.elevationDelta,
        'data-movement-badge-elevation-cost': movementInfo?.elevationCost,
        'data-movement-badge-heat-generated': movementInfo?.heatGenerated,
        'data-movement-badge-source-refs': source.sourceRefs,
        'data-movement-badge-rule-refs': source.ruleRefs,
        'data-movement-badge-projection-explanation': projectionExplanation,
      }}
      rect={{
        x: x - width / 2,
        y: chip?.rect.y ?? y + 6,
        width,
        height: chip?.rect.height ?? 12,
        rx: 3,
        fill: chip ? '#102034' : '#1e293b',
        stroke: chip ? '#a5f3fc' : undefined,
        opacity: 0.9,
      }}
      text={{
        x,
        y: chip?.textY ?? y + 15,
        fontSize: chip?.fontSize ?? 8,
        fontWeight: 'bold',
        fill: '#f8fafc',
      }}
    />
  );
}
