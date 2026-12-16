/**
 * RailToken — one selectable unit chip in the battle header's force lists.
 *
 * Wave 7.0 Gate 4 invariant: clicks call `onClick` → `setSelectedUnit` only.
 */

import React from 'react';

import type { GamePhase } from '@/types/gameplay/GameSessionCoreTypes';

import { AppIcon, type AppIconName } from '@/components/ui/AppIcon';

import type {
  IRailUnit,
  TacticalTurnRailProps,
  UnitRailStatus,
} from './TacticalTurnRail.types';

import { railStatusLabel } from './TacticalTurnRail.status';
import {
  FORCE_ACTIVE_CLASS,
  FORCE_DOT_CLASS,
  FORCE_RULE_CLASS,
  STATUS_CHIP_CLASS,
  type ForceTone,
} from './TacticalTurnRail.tokens';

const STATUS_ICON: Partial<Record<UnitRailStatus, AppIconName>> = {
  completed: 'check',
  destroyed: 'close',
  withdrawn: 'arrow-right',
  skipped: 'remove',
};

interface RailTokenProps {
  readonly unit: IRailUnit;
  readonly tone: ForceTone;
  readonly isSelected: boolean;
  readonly onClick: (unitId: string) => void;
  readonly shellMode: TacticalTurnRailProps['shellMode'];
  /** Phase the unit's status was derived for; names a finished activation. */
  readonly phase: GamePhase;
}

export function RailToken({
  unit,
  tone,
  isSelected,
  onClick,
  shellMode,
  phase,
}: RailTokenProps): React.ReactElement {
  const icon = STATUS_ICON[unit.status];
  const statusLabel = railStatusLabel(unit, phase);
  const isInteractive = unit.status !== 'destroyed';
  const isActive = unit.status === 'active';
  // Replay / spectator: the cursor drives focus, so no live activity pulse.
  const showActivePulse = isActive && shellMode === 'combat';

  return (
    <button
      type="button"
      disabled={!isInteractive}
      onClick={() => isInteractive && onClick(unit.id)}
      className={[
        'flex h-11 w-[8.5rem] min-w-[7rem] flex-col justify-center gap-0.5 rounded-[3px] border border-l-2 !px-2 !py-1 text-left !text-xs !leading-tight transition-colors',
        FORCE_RULE_CLASS[tone],
        isActive ? FORCE_ACTIVE_CLASS[tone] : '',
        STATUS_CHIP_CLASS[unit.status],
        isSelected
          ? 'outline outline-2 outline-offset-1 outline-tactical-primary'
          : '',
        'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-tactical-text-strong',
        isInteractive
          ? 'cursor-pointer hover:bg-tactical-surface-hover'
          : 'cursor-default',
      ]
        .filter(Boolean)
        .join(' ')}
      data-testid={`rail-unit-${unit.id}`}
      data-status={unit.status}
      data-side={unit.side ?? 'unassigned'}
      data-force-tone={tone}
      aria-label={`${unit.name} — ${statusLabel}`}
      aria-current={unit.isActive ? 'true' : undefined}
      aria-pressed={isSelected ? 'true' : 'false'}
    >
      {/* Name only — the raw catalog slug was an identifier leak (DC-07). */}
      <span
        className={`w-full truncate font-medium ${
          unit.status === 'completed' || unit.status === 'destroyed'
            ? 'line-through'
            : ''
        }`}
      >
        {unit.name}
      </span>
      <span className="flex w-full items-center gap-1 text-[10.5px] tracking-wide uppercase opacity-90">
        {isActive && (
          <span
            className={`h-1.5 w-1.5 flex-shrink-0 rounded-full ${FORCE_DOT_CLASS[tone]} ${
              showActivePulse ? 'motion-safe:animate-pulse' : ''
            }`}
            aria-hidden="true"
          />
        )}
        {icon && (
          <span className="flex-shrink-0 opacity-80" aria-hidden="true">
            <AppIcon name={icon} size="inline" />
          </span>
        )}
        <span className="truncate">{statusLabel}</span>
      </span>
    </button>
  );
}
