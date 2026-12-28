import React from 'react';

import type {
  ICombatRangeHex,
  IHexTerrain,
  IMovementRangeHex,
  IUnitToken,
} from '@/types/gameplay';
import type { ITacticalMapHexProjection } from '@/utils/gameplay/tacticalMapProjection';

import type { IMovementUsed } from '../overlays/waypointBadge';
import type { IsometricTerrainOccluderInfo } from './projection';

import { battleWindowClass } from '../compactBattle/BattleWindow';
import { CombatDetailRows } from './HexMapDisplay.combatDetailRows';
import { CombatTargetingContextRows } from './HexMapDisplay.combatTargetingContext';
import { CombinedTacticalHoverTooltip } from './HexMapDisplay.combinedTooltip';
import { CompactTabletopHoverTooltip } from './HexMapDisplay.compactTooltip';
import { MovementCostContextRows } from './HexMapDisplay.movementCostContext';
import { MovementModeOptionRows } from './HexMapDisplay.movementOptionRows';
import { MovementReasonContextRows } from './HexMapDisplay.movementReasonContext';
import { MovementStandUpContextRows } from './HexMapDisplay.movementStandUpContext';
import { ProjectionContextRows } from './HexMapDisplay.projectionTooltipRows';
import {
  IsometricOccluderContextRows,
  TerrainContextRows,
  TerrainHoverTooltip,
} from './HexMapDisplay.terrainTooltip';
import {
  formatCombatHoverStatusLabel,
  formatCombatHoverTargetLabel,
  formatMovementHoverCost,
  formatMovementHoverModeSuffix,
} from './HexMapDisplay.tooltipFormatters';

interface MapHtmlOverlaysProps {
  readonly hoverUnreachable: boolean;
  readonly hoverMovementInfo?: IMovementRangeHex;
  readonly hoverCombatInfo?: ICombatRangeHex;
  readonly hoverTerrainInfo?: IHexTerrain;
  readonly hoverProjectionInfo?: ITacticalMapHexProjection;
  readonly hoverIsometricOccluderInfo?: IsometricTerrainOccluderInfo;
  /**
   * Tabletop reading: a short player tooltip (choices, cost, heat, terrain,
   * real block/hazard/target reasons). False keeps the full diagnostics.
   */
  readonly compactTabletop?: boolean;
  /** Map tokens; the compact tooltip names only targets the viewer can see. */
  readonly tokens?: readonly IUnitToken[];
  /** What an earlier move of this turn used of every price shown. */
  readonly movementUsed?: IMovementUsed;
}

function renderMapHoverTooltip({
  hoverUnreachable,
  hoverMovementInfo,
  hoverCombatInfo,
  hoverTerrainInfo,
  hoverProjectionInfo,
  hoverIsometricOccluderInfo,
  compactTabletop = false,
  tokens,
  movementUsed,
}: MapHtmlOverlaysProps): React.ReactElement | null {
  if (compactTabletop) {
    return (
      <CompactTabletopHoverTooltip
        hoverUnreachable={hoverUnreachable}
        hoverMovementInfo={hoverMovementInfo}
        hoverCombatInfo={hoverCombatInfo}
        hoverTerrainInfo={hoverTerrainInfo}
        hoverProjectionInfo={hoverProjectionInfo}
        tokens={tokens}
        movementUsed={movementUsed}
      />
    );
  }

  if (hoverProjectionInfo?.movement && hoverProjectionInfo.combat) {
    return (
      <CombinedTacticalHoverTooltip
        projection={hoverProjectionInfo}
        isometricOccluderInfo={hoverIsometricOccluderInfo}
      />
    );
  }

  if (hoverMovementInfo) {
    return (
      <MovementHoverTooltip
        movementInfo={hoverMovementInfo}
        projection={hoverProjectionInfo}
        terrain={hoverTerrainInfo}
        isometricOccluderInfo={hoverIsometricOccluderInfo}
      />
    );
  }

  if (hoverUnreachable) {
    return (
      <UnreachableHoverTooltip
        terrain={hoverTerrainInfo}
        projection={hoverProjectionInfo}
        isometricOccluderInfo={hoverIsometricOccluderInfo}
      />
    );
  }

  if (hoverCombatInfo) {
    return (
      <CombatHoverTooltip
        combatInfo={hoverCombatInfo}
        projection={hoverProjectionInfo}
        terrain={hoverTerrainInfo}
        isometricOccluderInfo={hoverIsometricOccluderInfo}
      />
    );
  }

  if (!hoverTerrainInfo) return null;

  return (
    <TerrainHoverTooltip
      terrain={hoverTerrainInfo}
      projection={hoverProjectionInfo}
      isometricOccluderInfo={hoverIsometricOccluderInfo}
    />
  );
}

export function MapHtmlOverlays(
  props: MapHtmlOverlaysProps,
): React.ReactElement {
  return <>{renderMapHoverTooltip(props)}</>;
}

/** The hex's terrain, occluder and projection rows under one tooltip. */
function HoverContextRows({
  terrain,
  projection,
  isometricOccluderInfo,
  testIdPrefix,
}: {
  readonly terrain?: IHexTerrain;
  readonly projection?: ITacticalMapHexProjection;
  readonly isometricOccluderInfo?: IsometricTerrainOccluderInfo;
  readonly testIdPrefix: string;
}): React.ReactElement {
  return (
    <>
      {terrain && (
        <TerrainContextRows
          terrain={terrain}
          projection={projection}
          testIdPrefix={testIdPrefix}
        />
      )}
      <IsometricOccluderContextRows
        info={isometricOccluderInfo}
        testIdPrefix={testIdPrefix}
      />
      <ProjectionContextRows
        projection={projection}
        testIdPrefix={testIdPrefix}
      />
    </>
  );
}

function UnreachableHoverTooltip({
  terrain,
  projection,
  isometricOccluderInfo,
}: {
  readonly terrain?: IHexTerrain;
  readonly projection?: ITacticalMapHexProjection;
  readonly isometricOccluderInfo?: IsometricTerrainOccluderInfo;
}): React.ReactElement {
  return (
    <div
      className={`${battleWindowClass} text-tactical-text-strong pointer-events-none absolute top-2 left-1/2 max-w-[260px] -translate-x-1/2 px-2 py-1 text-xs font-normal`}
      data-testid="hex-unreachable-tooltip"
      role="tooltip"
    >
      <div>Unreachable</div>
      <HoverContextRows
        terrain={terrain}
        projection={projection}
        isometricOccluderInfo={isometricOccluderInfo}
        testIdPrefix="hex-unreachable-tooltip"
      />
    </div>
  );
}

function MovementHoverTooltip({
  movementInfo,
  projection,
  terrain,
  isometricOccluderInfo,
}: {
  readonly movementInfo: IMovementRangeHex;
  readonly projection?: ITacticalMapHexProjection;
  readonly terrain?: IHexTerrain;
  readonly isometricOccluderInfo?: IsometricTerrainOccluderInfo;
}): React.ReactElement {
  const movementMode = formatMovementHoverModeSuffix(movementInfo);
  const status = movementInfo.reachable ? 'Reachable' : 'Blocked';

  return (
    <div
      className={`${battleWindowClass} text-tactical-text-strong pointer-events-none absolute top-2 left-1/2 max-w-[300px] -translate-x-1/2 px-3 py-2 text-xs`}
      data-testid="hex-movement-tooltip"
      role="tooltip"
    >
      <div className="font-semibold" data-testid="hex-movement-tooltip-status">
        {status} - {movementInfo.movementType}
        {movementMode}
      </div>
      <div data-testid="hex-movement-tooltip-cost">
        MP: {formatMovementHoverCost(movementInfo.mpCost)}
      </div>
      <HoverContextRows
        terrain={terrain}
        projection={projection}
        isometricOccluderInfo={isometricOccluderInfo}
        testIdPrefix="hex-movement-tooltip"
      />
      <MovementModeOptionRows
        movementInfo={movementInfo}
        projection={projection}
        testId="hex-movement-tooltip-mode-options"
      />
      <MovementCostContextRows
        movementInfo={movementInfo}
        projection={projection}
        testIdPrefix="hex-movement-tooltip"
      />
      <MovementStandUpContextRows
        movementInfo={movementInfo}
        projection={projection}
        testIdPrefix="hex-movement-tooltip"
      />
      <MovementReasonContextRows
        movementInfo={movementInfo}
        projection={projection}
        testId="hex-movement-tooltip-reason"
      />
    </div>
  );
}

function CombatHoverTooltip({
  combatInfo,
  projection,
  terrain,
  isometricOccluderInfo,
}: {
  readonly combatInfo: ICombatRangeHex;
  readonly projection?: ITacticalMapHexProjection;
  readonly terrain?: IHexTerrain;
  readonly isometricOccluderInfo?: IsometricTerrainOccluderInfo;
}): React.ReactElement {
  const targetLabel = formatCombatHoverTargetLabel(combatInfo);

  return (
    <div
      className={`${battleWindowClass} text-tactical-text-strong pointer-events-none absolute top-2 left-1/2 max-w-[300px] -translate-x-1/2 px-3 py-2 text-xs`}
      data-testid="hex-combat-tooltip"
      role="tooltip"
    >
      <div className="font-semibold" data-testid="hex-combat-tooltip-status">
        {formatCombatHoverStatusLabel(combatInfo)}
      </div>
      <div data-testid="hex-combat-tooltip-target">Target: {targetLabel}</div>
      <CombatTargetingContextRows
        combatInfo={combatInfo}
        projection={projection}
        testIdPrefix="hex-combat-tooltip"
      />
      <HoverContextRows
        terrain={terrain}
        projection={projection}
        isometricOccluderInfo={isometricOccluderInfo}
        testIdPrefix="hex-combat-tooltip"
      />
      <CombatDetailRows
        combatInfo={combatInfo}
        projection={projection}
        testIdPrefix="hex-combat-tooltip"
      />
    </div>
  );
}
