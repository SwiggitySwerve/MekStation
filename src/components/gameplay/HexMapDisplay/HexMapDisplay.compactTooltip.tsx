import React from 'react';

import type {
  ICombatRangeHex,
  IHexTerrain,
  IMovementRangeHex,
  IUnitToken,
} from '@/types/gameplay';
import type { ITacticalMapHexProjection } from '@/utils/gameplay/tacticalMapProjection';

import type { IMovementUsed } from '../overlays/waypointBadge';

import { combatReasonText } from './HexMapDisplay.combatReasonContext';
import {
  CompactMovementRows,
  compactMovementTestIds,
} from './HexMapDisplay.compactMovementRows';
import { formatCompactCombatTargetLabel } from './HexMapDisplay.compactTargetLabel';
import {
  COMPACT_ROW_CLASS,
  COMPACT_SECTION_CLASS,
  CompactTerrainRows,
} from './HexMapDisplay.terrainTooltip';
import {
  CombatWeaponListing,
  formatCombatHoverStatusLabel,
  formatCombatWeaponLabel,
} from './HexMapDisplay.tooltipFormatters';

const COMPACT_TOOLTIP_CLASS =
  'bg-surface-deep/90 text-text-theme-primary pointer-events-none absolute top-2 left-1/2 max-w-[240px] -translate-x-1/2 rounded-tag px-2 py-1 text-xs leading-snug shadow';

function CompactCombatRows({
  combatInfo,
  tokens,
  testIdPrefix,
  statusTestId,
}: {
  readonly combatInfo: ICombatRangeHex;
  readonly tokens?: readonly IUnitToken[];
  readonly testIdPrefix: string;
  readonly statusTestId: string;
}): React.ReactElement {
  const weaponLabel = formatCombatWeaponLabel(
    combatInfo,
    CombatWeaponListing.Counts,
  );
  const reason = combatReasonText(combatInfo);

  return (
    <>
      <div className="font-semibold" data-testid={statusTestId}>
        {formatCombatHoverStatusLabel(combatInfo)}
      </div>
      <div className={COMPACT_ROW_CLASS} data-testid={`${testIdPrefix}-target`}>
        Target: {formatCompactCombatTargetLabel(combatInfo, tokens)}
      </div>
      {weaponLabel && (
        <div
          className={COMPACT_ROW_CLASS}
          data-testid={`${testIdPrefix}-weapons`}
        >
          {weaponLabel}
        </div>
      )}
      {reason && (
        <div
          className={COMPACT_ROW_CLASS}
          data-testid={`${testIdPrefix}-reason`}
        >
          {reason}
        </div>
      )}
    </>
  );
}

function CompactTooltipFrame({
  testId,
  projection,
  children,
}: {
  readonly testId: string;
  readonly projection?: ITacticalMapHexProjection;
  readonly children: React.ReactNode;
}): React.ReactElement {
  return (
    <div
      className={COMPACT_TOOLTIP_CLASS}
      data-testid={testId}
      data-tooltip-density="compact"
      data-tactical-tooltip-status={projection?.status}
      data-tactical-tooltip-intent={projection?.intent}
      role="tooltip"
    >
      {children}
    </div>
  );
}

export interface ICompactTabletopTooltipProps {
  readonly hoverUnreachable: boolean;
  readonly hoverUnreachableReason?: string;
  readonly hoverMovementInfo?: IMovementRangeHex;
  readonly hoverCombatInfo?: ICombatRangeHex;
  readonly hoverTerrainInfo?: IHexTerrain;
  readonly hoverProjectionInfo?: ITacticalMapHexProjection;
  /** Map tokens, for the viewer-visible names of hovered targets. */
  readonly tokens?: readonly IUnitToken[];
  /** What an earlier move of this turn used of every price shown. */
  readonly movementUsed?: IMovementUsed;
}

/**
 * Player-facing hover reading for the tabletop view: the same branch order as
 * the detailed tooltip, limited to choices, costs, terrain and real reasons.
 */
export function CompactTabletopHoverTooltip({
  hoverUnreachable,
  hoverUnreachableReason,
  hoverMovementInfo,
  hoverCombatInfo,
  hoverTerrainInfo,
  hoverProjectionInfo: projection,
  tokens,
  movementUsed,
}: ICompactTabletopTooltipProps): React.ReactElement | null {
  if (projection?.movement && projection.combat) {
    const prefix = 'hex-tactical-tooltip';
    return (
      <CompactTooltipFrame testId={prefix} projection={projection}>
        <CompactMovementRows
          movementInfo={projection.movement}
          projection={projection}
          used={movementUsed}
          testIds={compactMovementTestIds(
            `${prefix}-movement`,
            `${prefix}-movement`,
            `${prefix}-movement-options`,
          )}
        />
        <CompactTerrainRows
          terrain={projection.terrain}
          projection={projection}
          testIdPrefix={prefix}
          terrainTestId={`${prefix}-terrain-context`}
          showCover={false}
        />
        <div className={COMPACT_SECTION_CLASS}>
          <CompactCombatRows
            combatInfo={projection.combat}
            tokens={tokens}
            testIdPrefix={`${prefix}-combat`}
            statusTestId={`${prefix}-combat`}
          />
        </div>
      </CompactTooltipFrame>
    );
  }

  if (hoverMovementInfo) {
    const prefix = 'hex-movement-tooltip';
    return (
      <CompactTooltipFrame testId={prefix} projection={projection}>
        <CompactMovementRows
          movementInfo={hoverMovementInfo}
          projection={projection}
          used={movementUsed}
          testIds={compactMovementTestIds(
            prefix,
            `${prefix}-status`,
            `${prefix}-mode-options`,
          )}
        />
        <CompactTerrainRows
          terrain={hoverTerrainInfo}
          projection={projection}
          testIdPrefix={prefix}
          terrainTestId={`${prefix}-terrain-context`}
          showCover={false}
        />
      </CompactTooltipFrame>
    );
  }

  if (hoverUnreachable) {
    const prefix = 'hex-unreachable-tooltip';
    return (
      <CompactTooltipFrame testId={prefix} projection={projection}>
        <div className="font-semibold">Unreachable</div>
        {hoverUnreachableReason && (
          <div className={COMPACT_ROW_CLASS} data-testid={`${prefix}-reason`}>
            {hoverUnreachableReason}
          </div>
        )}
        <CompactTerrainRows
          terrain={hoverTerrainInfo}
          projection={projection}
          testIdPrefix={prefix}
          terrainTestId={`${prefix}-terrain-context`}
          showCover={false}
        />
      </CompactTooltipFrame>
    );
  }

  if (hoverCombatInfo) {
    const prefix = 'hex-combat-tooltip';
    return (
      <CompactTooltipFrame testId={prefix} projection={projection}>
        <CompactCombatRows
          combatInfo={hoverCombatInfo}
          tokens={tokens}
          testIdPrefix={prefix}
          statusTestId={`${prefix}-status`}
        />
        <CompactTerrainRows
          terrain={hoverTerrainInfo}
          projection={projection}
          testIdPrefix={prefix}
          terrainTestId={`${prefix}-terrain-context`}
          showCover={false}
        />
      </CompactTooltipFrame>
    );
  }

  if (!hoverTerrainInfo) return null;

  const prefix = 'hex-terrain-tooltip';
  return (
    <CompactTooltipFrame testId={prefix} projection={projection}>
      <CompactTerrainRows
        terrain={hoverTerrainInfo}
        projection={projection}
        testIdPrefix={prefix}
        terrainTestId={`${prefix}-title`}
        showCover
        isTitle
      />
    </CompactTooltipFrame>
  );
}
