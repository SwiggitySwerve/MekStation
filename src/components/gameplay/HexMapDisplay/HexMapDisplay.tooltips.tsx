import React from 'react';

import type {
  ICombatRangeHex,
  IHexTerrain,
  IMovementRangeHex,
  IUnitToken,
} from '@/types/gameplay';
import type {
  MapMovementKind,
  MapMovementPointLegendState,
} from '@/types/gameplay/MapMovementLegend';
import type { ITacticalMapHexProjection } from '@/utils/gameplay/tacticalMapProjection';

import type { IsometricTerrainOccluderInfo } from './projection';

import { BattleOutlet } from '../compactBattle/BattleSurface';
import { CombatC3ContextRows } from './HexMapDisplay.combatC3Context';
import { CombatCoverContextRows } from './HexMapDisplay.combatCoverContext';
import { CombatEnvironmentContextRows } from './HexMapDisplay.combatEnvironmentContext';
import { CombatIndirectFireContextRows } from './HexMapDisplay.combatIndirectFireContext';
import { CombatLosContextRows } from './HexMapDisplay.combatLosContext';
import { CombatMinimumRangeContextRows } from './HexMapDisplay.combatMinimumRangeContext';
import { CombatReasonContextRows } from './HexMapDisplay.combatReasonContext';
import { CombatTargetingContextRows } from './HexMapDisplay.combatTargetingContext';
import { CombatVisibilityContextRows } from './HexMapDisplay.combatVisibilityContext';
import { CombatWeaponImpactRows } from './HexMapDisplay.combatWeaponImpacts';
import { CombatWeaponOptionRows } from './HexMapDisplay.combatWeaponOptions';
import { CombinedTacticalHoverTooltip } from './HexMapDisplay.combinedTooltip';
import { CompactTabletopHoverTooltip } from './HexMapDisplay.compactTooltip';
import { MovementCostContextRows } from './HexMapDisplay.movementCostContext';
import { MovementModeOptionRows } from './HexMapDisplay.movementOptionRows';
import { MovementReasonContextRows } from './HexMapDisplay.movementReasonContext';
import { MovementStandUpContextRows } from './HexMapDisplay.movementStandUpContext';
import { MapMovementPointLegend } from './HexMapDisplay.mpLegend';
import { ProjectionContextRows } from './HexMapDisplay.projectionTooltipRows';
import {
  IsometricOccluderContextRows,
  TerrainContextRows,
  TerrainHoverTooltip,
} from './HexMapDisplay.terrainTooltip';
import { CombatToHitModifierRows } from './HexMapDisplay.toHitModifierRows';
import {
  formatCombatHoverStatusLabel,
  formatCombatHoverTargetLabel,
  formatCombatWeaponImpactLabel,
  formatCombatWeaponLabel,
  formatMovementHoverCost,
  formatMovementHoverModeSuffix,
  formatToHitModifierLabel,
} from './HexMapDisplay.tooltipFormatters';

interface MapHtmlOverlaysProps {
  readonly hoverUnreachable: boolean;
  readonly hoverUnreachableReason?: string;
  readonly hoverMovementInfo?: IMovementRangeHex;
  readonly hoverCombatInfo?: ICombatRangeHex;
  readonly hoverTerrainInfo?: IHexTerrain;
  readonly hoverProjectionInfo?: ITacticalMapHexProjection;
  readonly hoverIsometricOccluderInfo?: IsometricTerrainOccluderInfo;
  readonly mpLegend?: MapMovementPointLegendState;
  readonly onMovementModeSelect?: (mode: MapMovementKind) => void;
  /**
   * Tabletop reading: a short player tooltip (choices, cost, heat, terrain,
   * real block/hazard/target reasons). False keeps the full diagnostics.
   */
  readonly compactTabletop?: boolean;
  /** Map tokens; the compact tooltip names only targets the viewer can see. */
  readonly tokens?: readonly IUnitToken[];
}

function renderMapHoverTooltip({
  hoverUnreachable,
  hoverUnreachableReason,
  hoverMovementInfo,
  hoverCombatInfo,
  hoverTerrainInfo,
  hoverProjectionInfo,
  hoverIsometricOccluderInfo,
  compactTabletop = false,
  tokens,
}: MapHtmlOverlaysProps): React.ReactElement | null {
  if (compactTabletop) {
    return (
      <CompactTabletopHoverTooltip
        hoverUnreachable={hoverUnreachable}
        hoverUnreachableReason={hoverUnreachableReason}
        hoverMovementInfo={hoverMovementInfo}
        hoverCombatInfo={hoverCombatInfo}
        hoverTerrainInfo={hoverTerrainInfo}
        hoverProjectionInfo={hoverProjectionInfo}
        tokens={tokens}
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
        reason={hoverUnreachableReason}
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

export function MapHtmlOverlays({
  hoverUnreachable,
  hoverUnreachableReason,
  hoverMovementInfo,
  hoverCombatInfo,
  hoverTerrainInfo,
  hoverProjectionInfo,
  hoverIsometricOccluderInfo,
  mpLegend,
  onMovementModeSelect,
  compactTabletop = false,
  tokens,
  paintKey,
}: MapHtmlOverlaysProps & {
  /** Folded into the movement legend when there is one. */
  readonly paintKey?: React.ReactNode;
}): React.ReactElement {
  return (
    <>
      {renderMapHoverTooltip({
        hoverUnreachable,
        hoverUnreachableReason,
        hoverMovementInfo,
        hoverCombatInfo,
        hoverTerrainInfo,
        hoverProjectionInfo,
        hoverIsometricOccluderInfo,
        mpLegend,
        onMovementModeSelect,
        compactTabletop,
        tokens,
      })}
      {mpLegend && (
        <BattleOutlet into="legend">
          <MapMovementPointLegend
            {...mpLegend}
            onMovementModeSelect={onMovementModeSelect}
            paintKey={paintKey}
          />
        </BattleOutlet>
      )}
    </>
  );
}

function UnreachableHoverTooltip({
  reason,
  terrain,
  projection,
  isometricOccluderInfo,
}: {
  readonly reason?: string;
  readonly terrain?: IHexTerrain;
  readonly projection?: ITacticalMapHexProjection;
  readonly isometricOccluderInfo?: IsometricTerrainOccluderInfo;
}): React.ReactElement {
  return (
    <div
      className="bg-surface-deep/90 text-text-theme-primary pointer-events-none absolute top-2 left-1/2 max-w-[260px] -translate-x-1/2 rounded px-2 py-1 text-xs font-medium shadow"
      data-testid="hex-unreachable-tooltip"
      role="tooltip"
    >
      <div>Unreachable</div>
      {reason && (
        <div
          className="text-text-theme-primary mt-0.5 text-[11px] font-normal"
          data-testid="hex-unreachable-tooltip-reason"
        >
          {reason}
        </div>
      )}
      {terrain && (
        <TerrainContextRows
          terrain={terrain}
          projection={projection}
          testIdPrefix="hex-unreachable-tooltip"
        />
      )}
      <IsometricOccluderContextRows
        info={isometricOccluderInfo}
        testIdPrefix="hex-unreachable-tooltip"
      />
      <ProjectionContextRows
        projection={projection}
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
      className="bg-surface-deep/90 text-text-theme-primary pointer-events-none absolute top-2 left-1/2 max-w-[300px] -translate-x-1/2 rounded px-3 py-2 text-xs shadow"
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
      {terrain && (
        <TerrainContextRows
          terrain={terrain}
          projection={projection}
          testIdPrefix="hex-movement-tooltip"
        />
      )}
      <IsometricOccluderContextRows
        info={isometricOccluderInfo}
        testIdPrefix="hex-movement-tooltip"
      />
      <ProjectionContextRows
        projection={projection}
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
  const weaponLabel = formatCombatWeaponLabel(combatInfo);
  const modifierLabel = formatToHitModifierLabel(combatInfo);
  const weaponImpactLabel = formatCombatWeaponImpactLabel(combatInfo);

  return (
    <div
      className="bg-surface-deep/90 text-text-theme-primary pointer-events-none absolute top-2 left-1/2 max-w-[300px] -translate-x-1/2 rounded px-3 py-2 text-xs shadow"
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
      {terrain && (
        <TerrainContextRows
          terrain={terrain}
          projection={projection}
          testIdPrefix="hex-combat-tooltip"
        />
      )}
      <IsometricOccluderContextRows
        info={isometricOccluderInfo}
        testIdPrefix="hex-combat-tooltip"
      />
      <ProjectionContextRows
        projection={projection}
        testIdPrefix="hex-combat-tooltip"
      />
      {weaponLabel && (
        <div data-testid="hex-combat-tooltip-weapons">{weaponLabel}</div>
      )}
      <CombatWeaponOptionRows
        combatInfo={combatInfo}
        projection={projection}
        testId="hex-combat-tooltip-weapon-options"
      />
      <CombatEnvironmentContextRows
        combatInfo={combatInfo}
        projection={projection}
        testId="hex-combat-tooltip-environment-context"
      />
      {weaponImpactLabel && (
        <div data-testid="hex-combat-tooltip-weapon-impact">
          {weaponImpactLabel}
        </div>
      )}
      <CombatWeaponImpactRows
        combatInfo={combatInfo}
        projection={projection}
        testId="hex-combat-tooltip-weapon-impact-detail"
      />
      <CombatVisibilityContextRows
        combatInfo={combatInfo}
        projection={projection}
        testId="hex-combat-tooltip-visibility"
      />
      <CombatCoverContextRows
        combatInfo={combatInfo}
        projection={projection}
        testId="hex-combat-tooltip-cover"
      />
      <CombatMinimumRangeContextRows
        combatInfo={combatInfo}
        projection={projection}
        testId="hex-combat-tooltip-minimum-range"
      />
      <CombatIndirectFireContextRows
        combatInfo={combatInfo}
        projection={projection}
        testId="hex-combat-tooltip-indirect-fire"
      />
      <CombatC3ContextRows
        combatInfo={combatInfo}
        projection={projection}
        testId="hex-combat-tooltip-c3-context"
      />
      <CombatLosContextRows
        combatInfo={combatInfo}
        projection={projection}
        testId="hex-combat-tooltip-los-context"
      />
      {modifierLabel && (
        <div data-testid="hex-combat-tooltip-modifiers">{modifierLabel}</div>
      )}
      <CombatToHitModifierRows
        combatInfo={combatInfo}
        projection={projection}
        testId="hex-combat-tooltip-to-hit-modifiers"
      />
      <CombatReasonContextRows
        combatInfo={combatInfo}
        projection={projection}
        testId="hex-combat-tooltip-reason"
      />
    </div>
  );
}
