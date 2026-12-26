import React from 'react';

import type {
  IMovementRangeHex,
  IMovementRangeModeOption,
} from '@/types/gameplay';
import type { ITacticalMapHexProjection } from '@/utils/gameplay/tacticalMapProjection';

import { movementOptionBlockedDetail } from '@/utils/gameplay/tacticalMapProjection.movementFormatting';

import {
  formatMovementOptionTitle,
  movementOptionSetAttributes,
  movementOptionsForBadge,
} from './HexCell.movementOptionSummaries';
import {
  movementProjectionSourceMetadata,
  tacticalProjectionDataAttributes,
} from './HexMapDisplay.tacticalProjectionAttributes';

function optionTestIdSuffix(
  option: IMovementRangeModeOption,
  index: number,
): string {
  const mode = option.movementMode ? `-${option.movementMode}` : '';
  return `${option.movementType}${mode}-${index}`;
}

export function MovementModeOptionRows({
  movementInfo,
  projection,
  testId,
}: {
  readonly movementInfo: IMovementRangeHex;
  readonly projection?: ITacticalMapHexProjection;
  readonly testId: string;
}): React.ReactElement | null {
  const options = movementOptionsForBadge(movementInfo);
  if (options.length <= 1) return null;

  const source = movementProjectionSourceMetadata(projection?.sourceReferences);
  const projectionAttributes = tacticalProjectionDataAttributes(source);

  return (
    <div
      className="border-border-theme/70 text-text-theme-primary mt-1 border-t pt-1 text-[11px]"
      data-testid={testId}
      {...projectionAttributes}
      data-movement-option-count={options.length}
      {...movementOptionSetAttributes(movementInfo, options)}
      data-movement-option-source-refs={source.sourceRefs}
      data-movement-option-rule-refs={source.ruleRefs}
    >
      <div data-testid={`${testId}-title`}>Movement options:</div>
      {options.map((option, index) => {
        const blockedDetail = movementOptionBlockedDetail(option);
        return (
          <div
            key={`${option.movementType}-${option.movementMode ?? 'mode'}-${index}`}
            data-testid={`${testId}-option-${optionTestIdSuffix(option, index)}`}
            {...projectionAttributes}
            data-movement-option-type={option.movementType}
            data-movement-option-mode={option.movementMode}
            data-movement-option-state={
              option.reachable ? 'reachable' : 'blocked'
            }
            data-movement-option-cost={option.mpCost}
            data-movement-option-terrain-cost={option.terrainCost}
            data-movement-option-turning-cost={option.turningCost}
            data-movement-option-elevation-delta={option.elevationDelta}
            data-movement-option-elevation-cost={option.elevationCost}
            data-movement-option-heat={option.heatGenerated}
            data-movement-option-conversion-step-count={
              option.conversionStepCount
            }
            data-movement-option-conversion-mp-cost={option.conversionMpCost}
            data-movement-option-altitude-control-step-count={
              option.altitudeControlStepCount
            }
            data-movement-option-altitude-control-mp-cost={
              option.altitudeControlMpCost
            }
            data-movement-option-automatic-landing-required={
              option.automaticLandingRequired ? 'true' : undefined
            }
            data-movement-option-automatic-landing-mode={
              option.automaticLandingMode
            }
            data-movement-option-automatic-landing-distance={
              option.automaticLandingDistance
            }
            data-movement-option-automatic-landing-minimum-distance={
              option.automaticLandingMinimumDistance
            }
            data-movement-option-automatic-landing-reason={
              option.automaticLandingReason
            }
            data-movement-option-blocked-reason={blockedDetail}
            data-movement-option-invalid-reason={option.movementInvalidReason}
            data-movement-option-invalid-details={option.movementInvalidDetails}
            data-movement-option-source-refs={source.sourceRefs}
            data-movement-option-rule-refs={source.ruleRefs}
          >
            {formatMovementOptionTitle(option)}
          </div>
        );
      })}
    </div>
  );
}
