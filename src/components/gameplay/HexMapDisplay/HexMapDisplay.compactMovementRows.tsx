import React from 'react';

import type {
  IMovementRangeHex,
  IMovementRangeModeOption,
} from '@/types/gameplay';
import type { ITacticalMapHexProjection } from '@/utils/gameplay/tacticalMapProjection';

import { movementOptionBlockedDetail } from '@/utils/gameplay/tacticalMapProjection.movementFormatting';

import {
  movementUsedSentence,
  type IMovementUsed,
} from '../overlays/waypointBadge';
import { movementOptionsForBadge } from './HexCell.movementOptionSummaries';
import { movementReasonText } from './HexMapDisplay.movementReasonContext';
import { MovementStandUpContextRows } from './HexMapDisplay.movementStandUpContext';
import {
  capitalizeHoverLabel,
  COMPACT_ROW_CLASS,
} from './HexMapDisplay.terrainTooltip';
import {
  formatMovementHoverCost,
  formatMovementHoverModeSuffix,
} from './HexMapDisplay.tooltipFormatters';

function movementTitle(
  option: Pick<IMovementRangeModeOption, 'movementMode' | 'movementType'>,
): string {
  return `${capitalizeHoverLabel(option.movementType)}${formatMovementHoverModeSuffix(option)}`;
}

function formatHeat(heat: number | undefined): string | undefined {
  return heat ? `Heat +${heat}` : undefined;
}

function formatCompactMovementOption(option: IMovementRangeModeOption): string {
  if (!option.reachable) {
    const detail = movementOptionBlockedDetail(option);
    return `${movementTitle(option)} blocked${detail ? `: ${detail}` : ''}`;
  }
  return [
    `${movementTitle(option)} ${formatMovementHoverCost(option.mpCost)} MP`,
    formatHeat(option.heatGenerated),
  ]
    .filter(Boolean)
    .join(' · ');
}

function formatSignedPart(label: string, value: number | undefined) {
  return value ? `${label} ${value > 0 ? '+' : ''}${value}` : undefined;
}

function compactMovementCostParts(
  movementInfo: IMovementRangeHex,
): readonly string[] {
  return [
    formatSignedPart('Terrain', movementInfo.terrainCost),
    formatSignedPart('Turning', movementInfo.turningCost),
    formatSignedPart('Elevation', movementInfo.elevationCost),
    formatSignedPart('Conversion', movementInfo.conversionMpCost),
    formatSignedPart('Altitude control', movementInfo.altitudeControlMpCost),
    movementInfo.automaticLandingRequired
      ? 'Automatic landing required'
      : undefined,
  ].filter((part): part is string => Boolean(part));
}

/** Distinct option labels; identical duplicates collapse into one. */
function distinctMovementOptions(movementInfo: IMovementRangeHex): readonly {
  readonly option: IMovementRangeModeOption;
  readonly label: string;
}[] {
  const seen = new Set<string>();
  return movementOptionsForBadge(movementInfo).flatMap((option) => {
    const label = formatCompactMovementOption(option);
    if (seen.has(label)) return [];
    seen.add(label);
    return [{ option, label }];
  });
}

export interface ICompactMovementTestIds {
  readonly status: string;
  readonly cost: string;
  readonly costBreakdown: string;
  readonly options: string;
  readonly reason: string;
  readonly standUpPrefix: string;
}

export function compactMovementTestIds(
  prefix: string,
  status: string,
  options: string,
): ICompactMovementTestIds {
  return {
    status,
    cost: `${prefix}-cost`,
    costBreakdown: `${prefix}-cost-breakdown`,
    options,
    reason: `${prefix}-reason`,
    standUpPrefix: prefix,
  };
}

/** Compact tabletop movement reading: choice, cost, heat and real reasons. */
export function CompactMovementRows({
  movementInfo,
  projection,
  testIds,
  used,
}: {
  readonly movementInfo: IMovementRangeHex;
  readonly used?: IMovementUsed;
  readonly projection?: ITacticalMapHexProjection;
  readonly testIds: ICompactMovementTestIds;
}): React.ReactElement {
  const options = distinctMovementOptions(movementInfo);
  const showOptions = options.length > 1;
  // The headline already gives the reachable cost; alternatives skip it.
  const headline = movementInfo.reachable
    ? formatCompactMovementOption({
        movementType: movementInfo.movementType,
        movementMode: movementInfo.movementMode,
        reachable: true,
        mpCost: movementInfo.mpCost,
        heatGenerated: movementInfo.heatGenerated,
      })
    : undefined;
  const alternatives = options.filter(({ label }) => label !== headline);
  const costParts = movementInfo.reachable
    ? compactMovementCostParts(movementInfo)
    : [];
  const reason = movementInfo.reachable
    ? undefined
    : movementReasonText(movementInfo);

  return (
    <>
      <div className="font-semibold" data-testid={testIds.status}>
        {movementInfo.reachable ? (
          <>
            {movementTitle(movementInfo)} ·{' '}
            <span data-testid={testIds.cost}>
              {formatMovementHoverCost(movementInfo.mpCost)} MP
            </span>
            {formatHeat(movementInfo.heatGenerated)
              ? ` · ${formatHeat(movementInfo.heatGenerated)}`
              : ''}
          </>
        ) : (
          `${movementTitle(movementInfo)} blocked`
        )}
      </div>
      {used && movementInfo.reachable && (
        <div className={COMPACT_ROW_CLASS}>{movementUsedSentence(used)}</div>
      )}
      {costParts.length > 0 && (
        <div className={COMPACT_ROW_CLASS} data-testid={testIds.costBreakdown}>
          {costParts.join(' · ')}
        </div>
      )}
      {showOptions && (
        <div className={COMPACT_ROW_CLASS} data-testid={testIds.options}>
          {alternatives.map(({ option, label }, index) => (
            <div
              key={label}
              data-testid={`${testIds.options}-option-${option.movementType}-${index}`}
              data-movement-option-state={
                option.reachable ? 'reachable' : 'blocked'
              }
            >
              {label}
            </div>
          ))}
        </div>
      )}
      {reason && !showOptions && (
        <div className={COMPACT_ROW_CLASS} data-testid={testIds.reason}>
          {reason}
        </div>
      )}
      <div className={COMPACT_ROW_CLASS}>
        <MovementStandUpContextRows
          movementInfo={movementInfo}
          projection={projection}
          testIdPrefix={testIds.standUpPrefix}
        />
      </div>
    </>
  );
}
