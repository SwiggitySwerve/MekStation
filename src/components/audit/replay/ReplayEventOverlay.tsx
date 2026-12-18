/**
 * ReplayEventOverlay Component
 * Floating card showing current event details during replay.
 *
 * @spec openspec/specs/audit-timeline/spec.md
 */

import React from 'react';

import {
  formatAuditEventType,
  formatAuditTimestamp,
} from '@/components/audit/auditEventFormatters';
import { Badge } from '@/components/ui/Badge';
import { Card } from '@/components/ui/Card';
import { SvgIcon } from '@/components/ui/SvgIcon';
import { type IBaseEvent, EventCategory } from '@/types/events';
import { isHexCoordinate } from '@/types/gameplay/HexGridInterfaces';

// =============================================================================
// Types
// =============================================================================

export type OverlayPosition =
  | 'inline'
  | 'top-left'
  | 'top-right'
  | 'bottom-left'
  | 'bottom-right';

export interface ReplayEventOverlayProps {
  /** Current event to display (null if no event selected) */
  event: IBaseEvent | null;
  /** A viewer-safe description from the recording at the current cursor. */
  description?: string;
  /** Zero-based position in this viewer's event list. */
  eventIndex?: number;
  /** Total events in replay */
  totalEvents?: number;
  /** Position of the overlay */
  position?: OverlayPosition;
  /** Optional additional class names */
  className?: string;
}

const positionClassByPosition: Record<OverlayPosition, string> = {
  inline: 'min-w-0 w-full break-words',
  'bottom-left': 'bottom-4 left-4',
  'bottom-right': 'bottom-4 right-4',
  'top-left': 'top-4 left-4',
  'top-right': 'top-4 right-4',
};

// =============================================================================
// Category Configuration
// =============================================================================

type CategoryDisplayConfig = {
  badgeVariant: 'amber' | 'cyan' | 'emerald' | 'violet' | 'rose' | 'slate';
  label: string;
  icon: React.ReactNode;
};

const CATEGORY_CONFIG: Record<EventCategory, CategoryDisplayConfig> = {
  [EventCategory.Game]: {
    badgeVariant: 'amber',
    label: 'Game',
    icon: (
      <SvgIcon
        size="inline"
        xmlns="http://www.w3.org/2000/svg"
        fill="none"
        viewBox="0 0 24 24"
        stroke="currentColor"
        className="h-4 w-4"
      >
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          d="M15.362 5.214A8.252 8.252 0 0 1 12 21 8.25 8.25 0 0 1 6.038 7.047 8.287 8.287 0 0 0 9 9.601a8.983 8.983 0 0 1 3.361-6.867 8.21 8.21 0 0 0 3 2.48Z"
        />
      </SvgIcon>
    ),
  },
  [EventCategory.Campaign]: {
    badgeVariant: 'cyan',
    label: 'Campaign',
    icon: (
      <SvgIcon
        size="inline"
        xmlns="http://www.w3.org/2000/svg"
        fill="none"
        viewBox="0 0 24 24"
        stroke="currentColor"
        className="h-4 w-4"
      >
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          d="M3 3v1.5M3 21v-6m0 0 2.77-.693a9 9 0 0 1 6.208.682l.108.054a9 9 0 0 0 6.086.71l3.114-.732a48.524 48.524 0 0 1-.005-10.499l-3.11.732a9 9 0 0 1-6.085-.711l-.108-.054a9 9 0 0 0-6.208-.682L3 4.5M3 15V4.5"
        />
      </SvgIcon>
    ),
  },
  [EventCategory.Pilot]: {
    badgeVariant: 'emerald',
    label: 'Pilot',
    icon: (
      <SvgIcon
        size="inline"
        xmlns="http://www.w3.org/2000/svg"
        fill="none"
        viewBox="0 0 24 24"
        stroke="currentColor"
        className="h-4 w-4"
      >
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          d="M15.75 6a3.75 3.75 0 1 1-7.5 0 3.75 3.75 0 0 1 7.5 0ZM4.501 20.118a7.5 7.5 0 0 1 14.998 0A17.933 17.933 0 0 1 12 21.75c-2.676 0-5.216-.584-7.499-1.632Z"
        />
      </SvgIcon>
    ),
  },
  [EventCategory.Repair]: {
    badgeVariant: 'violet',
    label: 'Repair',
    icon: (
      <SvgIcon
        size="inline"
        xmlns="http://www.w3.org/2000/svg"
        fill="none"
        viewBox="0 0 24 24"
        stroke="currentColor"
        className="h-4 w-4"
      >
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          d="M11.42 15.17 17.25 21A2.652 2.652 0 0 0 21 17.25l-5.877-5.877M11.42 15.17l2.496-3.03c.317-.384.74-.626 1.208-.766M11.42 15.17l-4.655 5.653a2.548 2.548 0 1 1-3.586-3.586l6.837-5.63m5.108-.233c.55-.164 1.163-.188 1.743-.14a4.5 4.5 0 0 0 4.486-6.336l-3.276 3.277a3.004 3.004 0 0 1-2.25-2.25l3.276-3.276a4.5 4.5 0 0 0-6.336 4.486c.091 1.076-.071 2.264-.904 2.95l-.102.085m-1.745 1.437L5.909 7.5H4.5L2.25 3.75l1.5-1.5L7.5 4.5v1.409l4.26 4.26m-1.745 1.437 1.745-1.437m6.615 8.206L15.75 15.75M4.867 19.125h.008v.008h-.008v-.008Z"
        />
      </SvgIcon>
    ),
  },
  [EventCategory.Award]: {
    badgeVariant: 'rose',
    label: 'Award',
    icon: (
      <SvgIcon
        size="inline"
        xmlns="http://www.w3.org/2000/svg"
        fill="none"
        viewBox="0 0 24 24"
        stroke="currentColor"
        className="h-4 w-4"
      >
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          d="M16.5 18.75h-9m9 0a3 3 0 0 1 3 3h-15a3 3 0 0 1 3-3m9 0v-3.375c0-.621-.503-1.125-1.125-1.125h-.871M7.5 18.75v-3.375c0-.621.504-1.125 1.125-1.125h.872m5.007 0H9.497m5.007 0a7.454 7.454 0 0 1-.982-3.172M9.497 14.25a7.454 7.454 0 0 0 .981-3.172M5.25 4.236c-.982.143-1.954.317-2.916.52A6.003 6.003 0 0 0 7.73 9.728M5.25 4.236V4.5c0 2.108.966 3.99 2.48 5.228M5.25 4.236V2.721C7.456 2.41 9.71 2.25 12 2.25c2.291 0 4.545.16 6.75.47v1.516M7.73 9.728a6.726 6.726 0 0 0 2.748 1.35m8.272-6.842V4.5c0 2.108-.966 3.99-2.48 5.228m2.48-5.492a46.32 46.32 0 0 1 2.916.52 6.003 6.003 0 0 1-5.395 4.972m0 0a6.726 6.726 0 0 1-2.749 1.35m0 0a6.772 6.772 0 0 1-2.927 0"
        />
      </SvgIcon>
    ),
  },
  [EventCategory.Meta]: {
    badgeVariant: 'slate',
    label: 'System',
    icon: (
      <SvgIcon
        size="inline"
        xmlns="http://www.w3.org/2000/svg"
        fill="none"
        viewBox="0 0 24 24"
        stroke="currentColor"
        className="h-4 w-4"
      >
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          d="M9.594 3.94c.09-.542.56-.94 1.11-.94h2.593c.55 0 1.02.398 1.11.94l.213 1.281c.063.374.313.686.645.87.074.04.147.083.22.127.325.196.72.257 1.075.124l1.217-.456a1.125 1.125 0 0 1 1.37.49l1.296 2.247a1.125 1.125 0 0 1-.26 1.431l-1.003.827c-.293.241-.438.613-.43.992a7.723 7.723 0 0 1 0 .255c-.008.378.137.75.43.991l1.004.827c.424.35.534.955.26 1.43l-1.298 2.247a1.125 1.125 0 0 1-1.369.491l-1.217-.456c-.355-.133-.75-.072-1.076.124a6.47 6.47 0 0 1-.22.128c-.331.183-.581.495-.644.869l-.213 1.281c-.09.543-.56.94-1.11.94h-2.594c-.55 0-1.019-.398-1.11-.94l-.213-1.281c-.062-.374-.312-.686-.644-.87a6.52 6.52 0 0 1-.22-.127c-.325-.196-.72-.257-1.076-.124l-1.217.456a1.125 1.125 0 0 1-1.369-.49l-1.297-2.247a1.125 1.125 0 0 1 .26-1.431l1.004-.827c.292-.24.437-.613.43-.991a6.932 6.932 0 0 1 0-.255c.007-.38-.138-.751-.43-.992l-1.004-.827a1.125 1.125 0 0 1-.26-1.43l1.297-2.247a1.125 1.125 0 0 1 1.37-.491l1.216.456c.356.133.751.072 1.076-.124.072-.044.146-.086.22-.128.332-.183.582-.495.644-.869l.214-1.28Z"
        />
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          d="M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z"
        />
      </SvgIcon>
    ),
  },
};

// =============================================================================
// Helper Functions
// =============================================================================

function formatPayloadSummaryValue(value: unknown): string | null {
  if (typeof value === 'string') {
    return value.length > 30 ? `${value.slice(0, 30)}...` : value;
  }

  if (typeof value === 'number' || typeof value === 'boolean') {
    return String(value);
  }

  if (Array.isArray(value)) {
    return `[${value.length} items]`;
  }

  if (isHexCoordinate(value)) return `(${value.q}, ${value.r})`;

  if (typeof value === 'object') {
    return '{...}';
  }

  return null;
}

/**
 * Generate payload summary.
 */
function generatePayloadSummary(
  payload: unknown,
  maxEntries: number = 3,
): Array<{ key: string; value: string }> {
  if (!payload || typeof payload !== 'object') {
    return [];
  }

  const obj = payload as Record<string, unknown>;
  const entries: Array<{ key: string; value: string }> = [];

  for (const [key, value] of Object.entries(obj)) {
    if (entries.length >= maxEntries) break;

    if (value === null || value === undefined) continue;

    const displayValue = formatPayloadSummaryValue(value);
    if (displayValue === null) continue;

    entries.push({ key, value: displayValue });
  }

  return entries;
}

/**
 * Get position classes for overlay.
 */
function getPositionClasses(position: OverlayPosition): string {
  const placement = positionClassByPosition[position];
  return position === 'inline' ? placement : 'absolute ' + placement;
}

// =============================================================================
// Component
// =============================================================================

export function ReplayEventOverlay({
  event,
  description,
  eventIndex,
  totalEvents,
  position = 'top-right',
  className = '',
}: ReplayEventOverlayProps): React.ReactElement | null {
  // Don't render if no event
  if (!event) {
    return (
      <div className={`${getPositionClasses(position)} ${className}`}>
        <Card
          variant="dark"
          className={
            position === 'inline'
              ? 'w-full'
              : 'border-border-theme/50 w-72 backdrop-blur-md'
          }
        >
          <div className="text-text-theme-muted flex items-center justify-center py-6">
            <span className="text-sm">No event selected</span>
          </div>
        </Card>
      </div>
    );
  }

  const config =
    CATEGORY_CONFIG[event.category] || CATEGORY_CONFIG[EventCategory.Meta];
  const payloadSummary = description
    ? []
    : generatePayloadSummary(event.payload);

  return (
    <div className={`${getPositionClasses(position)} ${className}`}>
      <Card
        variant="dark"
        className={
          position === 'inline'
            ? 'border-border-theme/50 w-full p-3!'
            : 'border-border-theme/50 animate-in fade-in slide-in-from-top-2 w-80 shadow-2xl backdrop-blur-md duration-200'
        }
      >
        {/* Header */}
        <div className="mb-3 flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2">
            {/* Category Icon */}
            <span className="bg-surface-raised/80 text-text-theme-secondary flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg">
              {config.icon}
            </span>

            <div className="min-w-0">
              <Badge variant={config.badgeVariant} size="sm" pill>
                {config.label}
              </Badge>
            </div>
          </div>

          {/* The recording's original sequence is shown separately below. */}
          {eventIndex !== undefined && totalEvents !== undefined && (
            <div className="flex-shrink-0 text-right">
              <div className="text-text-theme-muted text-xs">Event</div>
              <div className="text-text-theme-primary font-mono text-sm font-semibold">
                {eventIndex + 1}
                <span className="text-text-theme-muted font-normal">
                  {' '}
                  / {totalEvents}
                </span>
              </div>
            </div>
          )}
        </div>

        {/* Event Type */}
        <h3
          className={`text-text-theme-primary mb-1 font-semibold ${position === 'inline' ? 'text-base break-words' : 'truncate text-lg'}`}
        >
          {formatAuditEventType(event.type)}
        </h3>

        {/* Timestamp */}
        <p className="text-text-theme-muted mb-3 text-xs">
          {formatAuditTimestamp(event.timestamp, { includeSeconds: true })}
        </p>

        {description && (
          <p className="border-border-theme-subtle/30 text-text-theme-primary border-t pt-3 text-sm leading-relaxed text-balance break-words">
            {description}
          </p>
        )}
        {payloadSummary.length > 0 && (
          <div className="border-border-theme-subtle/30 space-y-1.5 border-t pt-3">
            {payloadSummary.map(({ key, value }) => (
              <div
                key={key}
                className="flex items-center justify-between gap-2 text-sm"
              >
                <span className="text-text-theme-muted truncate">{key}:</span>
                <span className="text-text-theme-secondary truncate font-mono">
                  {value}
                </span>
              </div>
            ))}
          </div>
        )}

        {/* Sequence Badge */}
        <div className="border-border-theme-subtle/30 mt-3 flex items-center justify-between border-t pt-3">
          <span className="text-text-theme-muted text-xs">Sequence</span>
          <code className="bg-surface-raised/50 text-accent rounded px-2 py-0.5 font-mono text-xs">
            #{event.sequence}
          </code>
        </div>
      </Card>
    </div>
  );
}

export default ReplayEventOverlay;
