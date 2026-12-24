import { Button, LoadingState, Notice, PageLayout } from '@/components/ui';
import { AppIcon } from '@/components/ui/AppIcon';
import { IconButton } from '@/components/ui/IconButton';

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
      <LoadingState message="Loading force..." />
    </PageLayout>
  );
}

interface ForceHeaderActionsProps {
  isSwapping: boolean;
  onToggleSwap: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onCopy: () => void;
}

export function ForceHeaderActions({
  isSwapping,
  onToggleSwap,
  onEdit,
  onDelete,
  onCopy,
}: ForceHeaderActionsProps): React.ReactElement {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button
        onClick={onEdit}
        data-testid="edit-force-btn"
        leftIcon={<AppIcon name="edit" size="inline" />}
      >
        Edit
      </Button>
      <Button onClick={onCopy} data-testid="copy-force-btn">
        Copy Force
      </Button>
      <Button
        onClick={onToggleSwap}
        leftIcon={<AppIcon name="swap" size="inline" />}
      >
        {isSwapping ? 'Cancel Swap' : 'Swap Slots'}
      </Button>
      <Button
        variant="danger"
        onClick={onDelete}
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
    <Notice
      className="mb-6"
      action={
        <IconButton
          icon="close"
          iconSize="inline"
          label="Dismiss error"
          onClick={onDismiss}
        />
      }
    >
      {forceError}
    </Notice>
  );
}
