import Link from 'next/link';

import {
  SkeletonText,
  SkeletonFormSection,
} from '@/components/common/SkeletonLoader';
import { Button, PageLayout } from '@/components/ui';
import { AppIcon } from '@/components/ui/AppIcon';

interface ForceLoadingStateProps {
  forceLoading: boolean;
  isInitialized: boolean;
}

export function ForceLoadingState({
  forceLoading,
  isInitialized,
}: ForceLoadingStateProps): React.ReactElement | null {
  if (isInitialized && !forceLoading) {
    return null;
  }

  return (
    <PageLayout
      title="Loading..."
      backLink="/gameplay/forces"
      backLabel="Back to Roster"
      maxWidth="wide"
    >
      <SkeletonFormSection title="Force Assignments">
        <div className="space-y-4">
          {[1, 2, 3, 4].map((index) => (
            <div
              key={index}
              className="bg-surface-raised/50 flex items-center gap-4 rounded-lg p-4"
            >
              <div className="bg-border-theme/50 h-10 w-10 animate-pulse rounded-lg" />
              <div className="flex-1 space-y-2">
                <SkeletonText width="w-32" />
                <SkeletonText width="w-48" />
              </div>
              <SkeletonText width="w-20" />
            </div>
          ))}
        </div>
      </SkeletonFormSection>

      <div className="border-border-theme-subtle mt-8 border-t pt-6">
        <SkeletonText width="w-32" />
      </div>
    </PageLayout>
  );
}

interface ForceHeaderActionsProps {
  onEdit: () => void;
  onDelete: () => void;
  onCopy: () => void;
}

export function ForceHeaderActions({
  onEdit,
  onDelete,
  onCopy,
}: ForceHeaderActionsProps): React.ReactElement {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <Button
        variant="secondary"
        size="sm"
        onClick={onEdit}
        data-testid="edit-force-btn"
        leftIcon={<AppIcon name="edit" size="inline" />}
      >
        Edit
      </Button>
      <Button
        variant="secondary"
        size="sm"
        onClick={onCopy}
        data-testid="copy-force-btn"
      >
        Copy Force
      </Button>
      <Button
        variant="ghost"
        size="sm"
        onClick={onDelete}
        className="text-red-400 hover:bg-red-900/20 hover:text-red-300"
        data-testid="delete-force-btn"
        leftIcon={<AppIcon name="trash" size="inline" />}
      >
        Delete
      </Button>
    </div>
  );
}

interface ForceErrorBannerProps {
  forceError: string;
  onDismiss: () => void;
}

export function ForceErrorBanner({
  forceError,
  onDismiss,
}: ForceErrorBannerProps): React.ReactElement {
  return (
    <div className="mb-6 rounded-lg border border-red-600/30 bg-red-900/20 p-4">
      <div className="flex items-center justify-between">
        <p className="text-sm text-red-400">{forceError}</p>
        <button onClick={onDismiss} className="text-red-400 hover:text-red-300">
          <AppIcon name="close" size="inline" />
        </button>
      </div>
    </div>
  );
}

interface ForcePilotsLinkBarProps {
  activePilotCount: number;
}

export function ForcePilotsLinkBar({
  activePilotCount,
}: ForcePilotsLinkBarProps): React.ReactElement {
  return (
    <div className="border-border-theme-subtle mt-8 border-t pt-6">
      <div className="flex items-center gap-6">
        <Link
          href="/gameplay/pilots"
          className="text-accent hover:text-accent/80 inline-flex items-center gap-2 transition-colors"
        >
          <AppIcon name="pilot" size="inline" />
          Manage Pilots
        </Link>
        <span className="text-text-theme-muted">&bull;</span>
        <span className="text-text-theme-secondary text-sm">
          {activePilotCount} active pilots available
        </span>
      </div>
    </div>
  );
}
