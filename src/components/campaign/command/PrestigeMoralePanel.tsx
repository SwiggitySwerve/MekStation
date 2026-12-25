/**
 * Prestige & Morale Panel
 *
 * The read-only Prestige & Morale command surface (CP3 —
 * `add-campaign-refit-and-prestige`, design D10). Shows the company's
 * current `MoraleState`, the recent morale transition history, and the
 * per-unit prestige scores.
 *
 * The surface is strictly read-only — morale and prestige change through
 * day processors and the post-battle prestige step, never the UI. No
 * mutation control is rendered here.
 *
 * @module components/campaign/command/PrestigeMoralePanel
 */

import Link from 'next/link';
import React from 'react';

import type {
  IMoraleTransition,
  IUnitPrestige,
  MoraleState,
} from '@/types/campaign/Prestige';

import { CampaignPanel } from '@/components/campaign/CampaignPanel';
import { CampaignRow } from '@/components/campaign/CampaignRow';
import { Badge, buttonClasses, EmptyState } from '@/components/ui';
import { AppIcon } from '@/components/ui/AppIcon';
import { MORALE_STATE_ORDER, PRESTIGE_MAX } from '@/types/campaign/Prestige';

// =============================================================================
// Morale presentation
// =============================================================================

/** Human-readable label for a morale state. */
function moraleLabel(state: MoraleState): string {
  return state.charAt(0).toUpperCase() + state.slice(1);
}

/** Badge colour by rank in `MORALE_STATE_ORDER` — worse states read warmer. */
const MORALE_VARIANTS = ['red', 'amber', 'slate', 'sky', 'emerald'] as const;

// =============================================================================
// Morale card
// =============================================================================

interface MoraleCardProps {
  readonly moraleState: MoraleState;
  readonly transitions: readonly IMoraleTransition[];
}

/** The current morale state plus a recent-transition list. */
function MoraleCard({
  moraleState,
  transitions,
}: MoraleCardProps): React.ReactElement {
  // Most-recent transitions first, capped at the last eight.
  const recent = [...transitions].slice(-8).reverse();

  return (
    <CampaignPanel
      title="Company Morale"
      data-testid="prestige-morale-card"
      actions={
        <Badge
          variant={
            MORALE_VARIANTS[MORALE_STATE_ORDER.indexOf(moraleState)] ??
            'emerald'
          }
          data-testid="morale-state-badge"
        >
          {moraleLabel(moraleState)}
        </Badge>
      }
    >
      <h3 className="text-text-theme-secondary mb-2 text-xs font-semibold tracking-wider uppercase">
        Recent Changes
      </h3>
      {recent.length === 0 ? (
        <p
          className="text-text-theme-secondary text-sm"
          data-testid="morale-transitions-empty"
        >
          Morale has not changed yet.
        </p>
      ) : (
        <ul className="space-y-1" data-testid="morale-transitions-list">
          {recent.map((t, i) => (
            <li
              key={`${t.occurredAt}-${i}`}
              className="text-text-theme-secondary flex items-center gap-2 text-sm"
              data-testid="morale-transition-row"
            >
              <span
                className={
                  t.direction === 'up' ? 'text-emerald-400' : 'text-red-400'
                }
              >
                <AppIcon
                  name={t.direction === 'up' ? 'arrow-up' : 'arrow-down'}
                  size="inline"
                />
              </span>
              <span>
                {moraleLabel(t.from)} → {moraleLabel(t.to)}
              </span>
              <span className="text-text-theme-secondary truncate text-xs">
                {t.reason}
              </span>
            </li>
          ))}
        </ul>
      )}
    </CampaignPanel>
  );
}

// =============================================================================
// Prestige list
// =============================================================================

interface PrestigeListProps {
  readonly unitPrestige: readonly IUnitPrestige[];
  /** Unit names by unit id. */
  readonly unitNames: Readonly<Record<string, string>>;
  /** Where battles are started; without it the empty list has no link. */
  readonly campaignHref?: string;
}

/** Per-unit prestige scores. */
function PrestigeList({
  unitPrestige,
  unitNames,
  campaignHref,
}: PrestigeListProps): React.ReactElement {
  if (unitPrestige.length === 0) {
    return (
      <EmptyState
        title="No Prestige Tracked Yet"
        message="Unit prestige is recorded after a unit's first battle."
        action={
          campaignHref && (
            <Link
              prefetch={false}
              href={`${campaignHref}/missions`}
              className={buttonClasses('primary')}
            >
              Go to Missions
            </Link>
          )
        }
        data-testid="command-empty"
      />
    );
  }

  // Highest prestige first.
  const sorted = [...unitPrestige].sort((a, b) => b.score - a.score);

  return (
    <ul className="space-y-2" data-testid="prestige-list">
      {sorted.map((record) => (
        <CampaignRow
          key={record.unitId}
          title={unitNames[record.unitId] ?? 'Unknown Unit'}
          data-testid={`prestige-row-${record.unitId}`}
          actions={
            <>
              <div className="bg-surface-raised h-2 w-32 overflow-hidden rounded">
                <div
                  className="bg-accent h-full"
                  style={{
                    width: `${(record.score / PRESTIGE_MAX) * 100}%`,
                  }}
                />
              </div>
              <span
                className="text-text-theme-primary w-10 text-right font-mono text-sm"
                data-testid={`prestige-score-${record.unitId}`}
              >
                {record.score}
              </span>
            </>
          }
        />
      ))}
    </ul>
  );
}

// =============================================================================
// Panel
// =============================================================================

export interface PrestigeMoralePanelProps {
  /** The company's current morale state. */
  readonly moraleState: MoraleState;
  /** The company's morale transition history. */
  readonly moraleTransitions: readonly IMoraleTransition[];
  /** Per-unit prestige records. */
  readonly unitPrestige: readonly IUnitPrestige[];
  /** Unit names by unit id; a unit without one is listed by its id. */
  readonly unitNames?: Readonly<Record<string, string>>;
  readonly campaignHref?: string;
}

/**
 * The Prestige & Morale surface — morale state + transitions, then the
 * per-unit prestige list. Read-only.
 */
export function PrestigeMoralePanel({
  moraleState,
  moraleTransitions,
  unitPrestige,
  unitNames = {},
  campaignHref,
}: PrestigeMoralePanelProps): React.ReactElement {
  return (
    <div className="space-y-4" data-testid="prestige-morale-panel">
      <MoraleCard moraleState={moraleState} transitions={moraleTransitions} />
      <CampaignPanel title="Unit Prestige">
        <PrestigeList
          unitPrestige={unitPrestige}
          unitNames={unitNames}
          campaignHref={campaignHref}
        />
      </CampaignPanel>
    </div>
  );
}
