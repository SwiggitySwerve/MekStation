import React from 'react';

import type { IInspectorProjection } from '@/types/gameplay/TacticalInspectorInterfaces';

import { Badge } from '@/components/ui/Badge';

type FriendlyProjection = Extract<IInspectorProjection, { kind: 'friendly' }>;

type TargetProjection = Extract<IInspectorProjection, { kind: 'target' }>;

interface InfoRowProps {
  readonly label: string;
  readonly testId: string;
  readonly children: React.ReactNode;
  readonly valueClassName?: string;
}

interface StatusBadgeSpec {
  readonly show: boolean;
  readonly label: string;
  readonly variant: React.ComponentProps<typeof Badge>['variant'];
}

function InfoRow({
  label,
  testId,
  children,
  valueClassName = 'text-text-theme-primary',
}: InfoRowProps): React.ReactElement {
  return (
    <div className="flex items-center justify-between text-xs">
      <span className="text-text-theme-muted">{label}</span>
      <span className={valueClassName} data-testid={testId}>
        {children}
      </span>
    </div>
  );
}

function heatStatusColor(heat: number): string {
  if (heat >= 20) return 'font-semibold text-red-600';
  return heat >= 10 ? 'font-medium text-amber-600' : 'text-text-theme-primary';
}

/** The badges whose `show` holds, in order; nothing when none does. */
function StatusFlags({
  badges,
}: {
  readonly badges: readonly StatusBadgeSpec[];
}): React.ReactElement | null {
  const visibleBadges = badges.filter((badge) => badge.show);
  if (visibleBadges.length === 0) return null;

  return (
    <div className="flex flex-wrap gap-1" data-testid="inspector-status-flags">
      {visibleBadges.map((badge) => (
        <Badge key={badge.label} size="sm" variant={badge.variant}>
          {badge.label}
        </Badge>
      ))}
    </div>
  );
}

export type { FriendlyProjection, TargetProjection };

export { InfoRow, StatusFlags, heatStatusColor };
