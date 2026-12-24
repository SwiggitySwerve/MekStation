/**
 * Force Card Component
 *
 * Compact display of a force for list views and roster pages.
 * Shows key force information and readiness status.
 */

import Link from 'next/link';
import React from 'react';

import { Card, Badge } from '@/components/ui';
import { AppIcon } from '@/components/ui/AppIcon';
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
  /** Whether this card is selected */
  isSelected?: boolean;
  /** The force's page. With it the whole card is one link to that page. */
  href?: string;
  /** Runs when the link is activated; does nothing without `href`. */
  onOpen?: () => void;
  /** Hierarchy depth for indentation */
  depth?: number;
  /** Additional CSS classes */
  className?: string;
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
  isSelected = false,
  href,
  onOpen,
  depth = 0,
  className = '',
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
      variant={isSelected ? 'interactive' : 'default'}
      data-testid={testId}
      className={`group relative transition-all ${isSelected ? 'ring-accent ring-2' : ''} ${className}`}
    >
      <div
        className="flex items-start gap-4"
        style={{ marginLeft: `${depth * 1.5}rem` }}
      >
        {/* Hierarchy indicator */}
        {depth > 0 && (
          <div className="border-border-theme-subtle h-full w-4 flex-shrink-0 border-l-2" />
        )}

        <div className="min-w-0 flex-1">
          {/* Header */}
          <div className="mb-2 flex items-center justify-between">
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <h3 className="text-text-theme-primary truncate font-semibold">
                {href ? (
                  // The link's ::after covers the card, so a click anywhere on
                  // it follows the link and the focus ring goes round the card.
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
          </div>

          {/* Affiliation */}
          {force.affiliation && (
            <div className="text-text-theme-secondary mb-2 text-sm">
              {force.affiliation}
            </div>
          )}

          {/* Stats row */}
          <ForceStatsCompleteness stats={stats} />
          <div className="flex items-center gap-4 text-sm">
            <div className="flex items-center gap-1">
              <span className="text-text-theme-muted">BV:</span>
              <span className="text-accent font-mono font-bold">
                {stats.totalBV.toLocaleString()}
              </span>
            </div>
            <div className="flex items-center gap-1">
              <span className="text-text-theme-muted">Tonnage:</span>
              <span className="text-text-theme-primary font-mono font-bold">
                {stats.totalTonnage}t
              </span>
            </div>
            <div className="flex items-center gap-1">
              <span className="text-text-theme-muted">Ready:</span>
              <span
                className={`font-mono font-bold ${
                  readinessPercent === 100
                    ? 'text-emerald-400'
                    : readinessPercent >= 50
                      ? 'text-amber-400'
                      : 'text-red-400'
                }`}
              >
                {readyCount}/{totalSlots - stats.emptySlots}
              </span>
            </div>
          </div>

          {/* Readiness bar */}
          <div className="mt-2">
            <div className="bg-surface-raised h-1 overflow-hidden rounded-full">
              <div
                className={`h-full transition-all ${
                  readinessPercent === 100
                    ? 'bg-emerald-500'
                    : readinessPercent >= 50
                      ? 'bg-amber-500'
                      : 'bg-red-500'
                }`}
                style={{ width: `${readinessPercent}%` }}
              />
            </div>
          </div>
        </div>

        {/* Arrow indicator */}
        {href && (
          <div className="flex-shrink-0 opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100">
            <AppIcon name="chevron-right" className="text-text-theme-muted" />
          </div>
        )}
      </div>
    </Card>
  );
}
