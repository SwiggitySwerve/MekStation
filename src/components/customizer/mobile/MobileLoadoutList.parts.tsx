import React from 'react';

import { AppIcon } from '@/components/ui/AppIcon';
import { formatTons } from '@/utils/formatting';
import { formatTonnage } from '@/utils/physical/tonnage';

import type { MobileLoadoutStats } from './MobileLoadoutHeader';

import {
  getBattleValueReadout,
  getHeatReadout,
  getWeightStatus,
} from '../shared/unitStatStatus';

interface SectionHeaderProps {
  title: string;
  count: number;
  isExpanded: boolean;
  onToggle: () => void;
  titleColor?: string;
}

export function SectionHeader({
  title,
  count,
  isExpanded,
  onToggle,
  titleColor = 'text-text-theme-primary',
}: SectionHeaderProps): React.ReactElement {
  return (
    <button
      onClick={onToggle}
      aria-expanded={isExpanded}
      className="bg-surface-raised/50 border-edge-box active:bg-surface-raised flex min-h-11 w-full items-center justify-between border-y px-2 py-1 transition-colors"
    >
      <span className={`text-xs font-semibold ${titleColor}`}>{title}</span>
      <div className="flex items-center gap-2">
        <span className="text-text-theme-secondary text-xs">({count})</span>
        <AppIcon
          name="chevron-down"
          size="inline"
          aria-hidden="true"
          className={`text-text-theme-muted transition-transform ${isExpanded ? 'rotate-180' : ' '}`}
        />
      </div>
    </button>
  );
}

// =============================================================================
// Stats Summary Component
// =============================================================================

interface StatsSummaryProps {
  stats: MobileLoadoutStats;
}

export function StatsSummary({ stats }: StatsSummaryProps): React.ReactElement {
  const weightOverage =
    getWeightStatus(stats.weightUsed, stats.weightMax) === 'error';
  const slotsOverage = stats.slotsUsed > stats.slotsMax;
  const heat = getHeatReadout(
    stats.heatGenerated,
    stats.heatDissipation,
    stats.equipmentDataError,
  );
  const heatNegative =
    stats.heatGenerated !== undefined &&
    stats.heatGenerated > stats.heatDissipation;
  const battleValue = getBattleValueReadout(
    stats.battleValue,
    stats.equipmentDataUnavailable,
    stats.equipmentDataError,
  );

  return (
    <div className="bg-surface-deep border-edge-box flex items-center justify-around border-b px-3 py-2 text-center">
      <div>
        <div className="text-text-theme-secondary text-xs uppercase">
          Weight
        </div>
        <div
          className={`text-sm font-semibold ${weightOverage ? 'text-red-400' : 'text-text-theme-primary'}`}
        >
          {formatTonnage(stats.weightUsed, 1)}
          <span className="text-text-theme-muted font-normal">
            {' / '}
            {formatTons(stats.weightMax)}
          </span>
        </div>
      </div>
      <div className="bg-edge-box h-8 w-px" />
      <div>
        <div className="text-text-theme-secondary text-xs uppercase">Slots</div>
        <div
          className={`text-sm font-semibold ${slotsOverage ? 'text-red-400' : 'text-text-theme-primary'}`}
        >
          {stats.slotsUsed}
          <span className="text-text-theme-muted font-normal">
            /{stats.slotsMax}
          </span>
        </div>
      </div>
      <div className="bg-edge-box h-8 w-px" />
      <div>
        <div className="text-text-theme-secondary text-xs uppercase">Heat</div>
        <div
          className={`text-sm font-semibold ${heat.unavailableReason ? 'text-amber-400' : heatNegative ? 'text-warning' : 'text-green-400'}`}
        >
          {heat.text}
          <span className="text-text-theme-muted font-normal">
            /{stats.heatDissipation}
          </span>
        </div>
      </div>
      <div className="bg-edge-box h-8 w-px" />
      <div>
        <div className="text-text-theme-secondary text-xs uppercase">BV</div>
        <div
          className={`text-sm font-semibold ${battleValue.status === 'normal' ? 'text-cyan-400' : 'text-amber-400'}`}
        >
          {battleValue.text}
        </div>
      </div>
    </div>
  );
}

// =============================================================================
// Section Column Headers Component
// =============================================================================

export function SectionColumnHeaders(): React.ReactElement {
  return (
    <div className="bg-surface-raised/30 border-edge-box text-text-theme-secondary/50 flex items-center border-b px-2 py-1 font-mono text-xs tracking-wide uppercase">
      <div className="mr-1 w-1 flex-shrink-0" />
      <div className="min-w-0 flex-1 text-left font-sans">Name</div>
      <div className="border-edge-box w-[28px] flex-shrink-0 border-l text-center">
        Loc
      </div>
      <div className="border-edge-box w-[44px] flex-shrink-0 border-l text-center">
        S/M/L
      </div>
      <div className="border-edge-box w-[20px] flex-shrink-0 border-l text-center">
        H
      </div>
      <div className="border-edge-box w-[20px] flex-shrink-0 border-l text-center">
        C
      </div>
      <div className="border-edge-box w-[28px] flex-shrink-0 border-l text-center">
        Wt
      </div>
      <div className="border-edge-box w-[45px] flex-shrink-0 border-l text-center">
        <AppIcon name="link" size="inline" aria-hidden="true" />
      </div>
      <div className="border-edge-box w-[45px] flex-shrink-0 border-l text-center">
        <AppIcon name="trash" size="inline" aria-hidden="true" />
      </div>
    </div>
  );
}

// =============================================================================
// Main Component
// =============================================================================
