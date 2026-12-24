/**
 * Force Card Component
 *
 * Compact display of a force on the roster page.
 * Shows key force information and readiness status.
 */

import Link from 'next/link';
import React from 'react';

import { Card, Badge } from '@/components/ui';
import {
  IForce,
  IForceSummary,
  ForceType,
  ForceStatus,
  getForceTypeName,
} from '@/types/force';

import { ForceStatsCompleteness } from './ForceStatsCompleteness';

// =============================================================================
// Types
// =============================================================================

export interface ForceCardProps {
  /** Force data */
  force: IForce | IForceSummary;
  /** The force's page. With it the whole card is one link to that page. */
  href?: string;
  /** Runs when the link is activated; does nothing without `href`. */
  onOpen?: () => void;
  /** Test ID for E2E testing */
  'data-testid'?: string;
}

// =============================================================================
// Helper Functions
// =============================================================================

const STATUS_BADGE_VARIANTS: Partial<
  Record<ForceStatus, 'emerald' | 'amber' | 'cyan' | 'muted'>
> = {
  [ForceStatus.Active]: 'emerald',
  [ForceStatus.Maintenance]: 'amber',
  [ForceStatus.Transit]: 'cyan',
  [ForceStatus.Disbanded]: 'muted',
};

const STATUS_LABELS: Partial<Record<ForceStatus, string>> = {
  [ForceStatus.Active]: 'Active',
  [ForceStatus.Maintenance]: 'Maintenance',
  [ForceStatus.Transit]: 'Transit',
  [ForceStatus.Disbanded]: 'Disbanded',
};

const FORCE_TYPE_VARIANTS: Partial<
  Record<ForceType, 'amber' | 'cyan' | 'violet' | 'muted'>
> = {
  [ForceType.Lance]: 'amber',
  [ForceType.Company]: 'amber',
  [ForceType.Battalion]: 'amber',
  [ForceType.Star]: 'cyan',
  [ForceType.Binary]: 'cyan',
  [ForceType.Cluster]: 'cyan',
  [ForceType.Level_II]: 'violet',
};

function getStatusBadgeVariant(
  status: ForceStatus,
): 'emerald' | 'amber' | 'cyan' | 'muted' {
  return STATUS_BADGE_VARIANTS[status] ?? 'muted';
}

function getStatusLabel(status: ForceStatus): string {
  return STATUS_LABELS[status] ?? 'Unknown';
}

function getForceTypeVariant(
  forceType: ForceType,
): 'amber' | 'cyan' | 'violet' | 'muted' {
  return FORCE_TYPE_VARIANTS[forceType] ?? 'muted';
}

// =============================================================================
// Component
// =============================================================================

export function ForceCard({
  force,
  href,
  onOpen,
  'data-testid': testId,
}: ForceCardProps): React.ReactElement {
  const stats = force.stats;
  const readyCount = Math.min(stats.assignedPilots, stats.assignedUnits);
  const totalSlots =
    stats.assignedPilots + stats.assignedUnits + stats.emptySlots - readyCount; // Avoid double counting

  const readinessPercent =
    totalSlots > 0 ? Math.round((readyCount / totalSlots) * 100) : 0;

  return (
    <Card
      variant="interactive"
      data-testid={testId}
      className="relative h-full"
    >
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <h3 className="text-text-theme-primary truncate font-semibold">
          {href ? (
            // The link's ::after covers the card, so a click anywhere on it
            // follows the link and the focus ring goes round the card.
            <Link
              href={href}
              prefetch={false}
              onClick={onOpen}
              aria-label={`${force.name}, ${getForceTypeName(force.forceType)}, ${getStatusLabel(force.status)}`}
              className="focus-visible:after:ring-accent after:absolute after:inset-0 after:rounded-xl focus-visible:outline-none focus-visible:after:ring-2"
            >
              {force.name}
            </Link>
          ) : (
            force.name
          )}
        </h3>
        <Badge variant={getForceTypeVariant(force.forceType)} size="sm">
          {getForceTypeName(force.forceType)}
        </Badge>
        <Badge variant={getStatusBadgeVariant(force.status)} size="sm">
          {getStatusLabel(force.status)}
        </Badge>
      </div>

      {force.affiliation && (
        <div className="text-text-theme-secondary mb-2 text-sm">
          {force.affiliation}
        </div>
      )}

      <ForceStatsCompleteness stats={stats} />
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
        <div className="flex items-center gap-1">
          <span className="text-text-theme-secondary">BV:</span>
          <span className="text-accent font-mono font-bold">
            {stats.totalBV.toLocaleString()}
          </span>
        </div>
        <div className="flex items-center gap-1">
          <span className="text-text-theme-secondary">Tonnage:</span>
          <span className="text-text-theme-primary font-mono font-bold">
            {stats.totalTonnage}t
          </span>
        </div>
        <span
          className={
            readinessPercent === 100
              ? 'text-emerald-400'
              : readinessPercent >= 50
                ? 'text-amber-400'
                : 'text-red-400'
          }
        >
          {readyCount} of {totalSlots} slots ready
        </span>
      </div>
    </Card>
  );
}
