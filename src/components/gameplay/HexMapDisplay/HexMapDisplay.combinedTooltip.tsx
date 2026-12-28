import React from 'react';

import type { ITacticalMapHexProjection } from '@/utils/gameplay/tacticalMapProjection';

import { formatTacticalProjectionSourceLabels } from '@/utils/gameplay/tacticalMapProjection';

import type { IsometricTerrainOccluderInfo } from './projection';

import { battleWindowClass } from '../compactBattle/BattleWindow';
import { CombatDetailRows } from './HexMapDisplay.combatDetailRows';
import { CombatTargetingContextRows } from './HexMapDisplay.combatTargetingContext';
import { MovementCostContextRows } from './HexMapDisplay.movementCostContext';
import { MovementModeOptionRows } from './HexMapDisplay.movementOptionRows';
import { MovementReasonContextRows } from './HexMapDisplay.movementReasonContext';
import { MovementStandUpContextRows } from './HexMapDisplay.movementStandUpContext';
import {
  formatProjectionStatusLabel,
  tacticalTooltipAttributes,
} from './HexMapDisplay.projectionTooltipRows';
import {
  IsometricOccluderContextRows,
  TerrainContextRows,
} from './HexMapDisplay.terrainTooltip';
import {
  formatCombatHoverStatusLabel,
  formatCombatHoverTargetLabel,
  formatMovementHoverCost,
  formatMovementHoverModeSuffix,
} from './HexMapDisplay.tooltipFormatters';

export function CombinedTacticalHoverTooltip({
  projection,
  isometricOccluderInfo,
}: {
  readonly projection: ITacticalMapHexProjection;
  readonly isometricOccluderInfo?: IsometricTerrainOccluderInfo;
}): React.ReactElement | null {
  const movementInfo = projection.movement;
  const combatInfo = projection.combat;
  if (!movementInfo || !combatInfo) return null;

  const movementMode = formatMovementHoverModeSuffix(movementInfo);
  const targetLabel = formatCombatHoverTargetLabel(combatInfo);

  return (
    <div
      className={`${battleWindowClass} text-tactical-text-strong pointer-events-none absolute top-2 left-1/2 max-w-[340px] -translate-x-1/2 px-3 py-2 text-xs`}
      data-testid="hex-tactical-tooltip"
      {...tacticalTooltipAttributes(projection)}
      role="tooltip"
    >
      <div className="font-semibold" data-testid="hex-tactical-tooltip-status">
        {formatProjectionStatusLabel(projection.status)} - {projection.intent}
      </div>
      <div
        className="text-text-theme-primary text-xs"
        data-testid="hex-tactical-tooltip-channel-status"
      >
        Movement channel: {projection.movementStatus}; combat channel:{' '}
        {projection.combatStatus}
      </div>
      <TerrainContextRows
        terrain={projection.terrain}
        projection={projection}
        testIdPrefix="hex-tactical-tooltip"
      />
      <IsometricOccluderContextRows
        info={isometricOccluderInfo}
        testIdPrefix="hex-tactical-tooltip"
      />
      <div
        className="border-edge-box mt-1 border-t pt-1"
        data-testid="hex-tactical-tooltip-movement"
      >
        Movement: {movementInfo.reachable ? 'reachable' : 'blocked'} -{' '}
        {movementInfo.movementType}
        {movementMode}; {formatMovementHoverCost(movementInfo.mpCost)} MP
      </div>
      <MovementModeOptionRows
        movementInfo={movementInfo}
        projection={projection}
        testId="hex-tactical-tooltip-movement-options"
      />
      <MovementCostContextRows
        movementInfo={movementInfo}
        projection={projection}
        testIdPrefix="hex-tactical-tooltip-movement"
      />
      <MovementStandUpContextRows
        movementInfo={movementInfo}
        projection={projection}
        testIdPrefix="hex-tactical-tooltip-movement"
      />
      <MovementReasonContextRows
        movementInfo={movementInfo}
        projection={projection}
        testId="hex-tactical-tooltip-movement-reason"
      />
      <div
        className="border-edge-box mt-1 border-t pt-1"
        data-testid="hex-tactical-tooltip-combat"
      >
        Combat: {formatCombatHoverStatusLabel(combatInfo)}
      </div>
      <div data-testid="hex-tactical-tooltip-combat-target">
        Target: {targetLabel}
      </div>
      <CombatTargetingContextRows
        combatInfo={combatInfo}
        projection={projection}
        testIdPrefix="hex-tactical-tooltip-combat"
      />
      <CombatDetailRows
        combatInfo={combatInfo}
        projection={projection}
        testIdPrefix="hex-tactical-tooltip-combat"
      />
      {projection.blockedReasons.length > 0 && (
        <div
          className="border-edge-box text-text-theme-primary mt-1 border-t pt-1 text-xs"
          data-testid="hex-tactical-tooltip-projection-reasons"
        >
          Projection: {projection.blockedReasons.join('; ')}
        </div>
      )}
      {projection.explanation && (
        <div
          className="border-edge-box text-text-theme-primary mt-1 border-t pt-1 text-xs"
          data-testid="hex-tactical-tooltip-projection-explanation"
        >
          Projection detail: {projection.explanation}
        </div>
      )}
      {projection.sourceReferences.length > 0 && (
        <div
          className="border-edge-box text-text-theme-primary mt-1 border-t pt-1 text-xs"
          data-testid="hex-tactical-tooltip-projection-sources"
        >
          Sources:{' '}
          {formatTacticalProjectionSourceLabels(projection.sourceReferences)}
        </div>
      )}
    </div>
  );
}
