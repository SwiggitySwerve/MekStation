import Link from 'next/link';
import React from 'react';

import { AppIcon } from '@/components/ui/AppIcon';

import { SettingsSection, SettingsSectionProps } from './SettingsShared';

export function AuditSettings({
  isExpanded,
  onToggle,
  onRef,
}: SettingsSectionProps): React.ReactElement {
  return (
    <SettingsSection
      id="audit"
      title="Audit Log"
      description="View event history and system logs"
      isExpanded={isExpanded}
      onToggle={onToggle}
      onRef={onRef}
    >
      <div className="space-y-4">
        <p className="text-text-theme-secondary text-sm">
          Browse the full event history of your campaigns, pilots, and games.
          Track changes, review decisions, and replay past sessions.
        </p>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Link
            href="/audit/timeline"
            className="bg-surface-raised/50 border-border-theme-subtle hover:bg-surface-raised hover:border-border-theme group flex items-center gap-3 rounded-lg border p-4 transition-all"
          >
            <div className="bg-accent/20 text-accent group-hover:bg-accent group-hover:text-on-accent flex h-10 w-10 items-center justify-center rounded-lg transition-colors">
              <AppIcon name="clock" />
            </div>
            <div>
              <div className="text-text-theme-primary group-hover:text-accent text-sm font-medium transition-colors">
                Event Timeline
              </div>
              <div className="text-text-theme-muted text-xs">
                Browse all events
              </div>
            </div>
          </Link>

          <Link
            href="/gameplay/games"
            className="bg-surface-raised/50 border-border-theme-subtle hover:bg-surface-raised hover:border-border-theme group flex items-center gap-3 rounded-lg border p-4 transition-all"
          >
            <div className="bg-accent/20 text-accent group-hover:bg-accent group-hover:text-on-accent flex h-10 w-10 items-center justify-center rounded-lg transition-colors">
              <AppIcon name="play" />
            </div>
            <div>
              <div className="text-text-theme-primary group-hover:text-accent text-sm font-medium transition-colors">
                Replay Player
              </div>
              <div className="text-text-theme-muted text-xs">
                Pick a game to replay
              </div>
            </div>
          </Link>
        </div>

        <div className="border-border-theme-subtle border-t pt-4">
          <div className="text-text-theme-muted text-xs">
            <strong className="text-text-theme-secondary">Tip:</strong> You can
            also access event history from individual pilot and force detail
            pages.
          </div>
        </div>
      </div>
    </SettingsSection>
  );
}
