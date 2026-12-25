import { KeyboardShortcutsHelp } from '@/components/audit/replay';
import { Button, IconButton, LoadingState, Notice } from '@/components/ui';
import { ModalOverlay } from '@/components/ui/ModalOverlay';

export function ReplayLoading(): React.ReactElement {
  return <LoadingState fullPage message="Loading game replay..." />;
}

interface ReplayErrorProps {
  message: string;
  onRetry: () => void;
  isRetrying: boolean;
}

export function ReplayError({
  message,
  onRetry,
  isRetrying,
}: ReplayErrorProps): React.ReactElement {
  return (
    <Notice
      className="m-2 shrink-0"
      action={
        <Button onClick={onRetry} isLoading={isRetrying} aria-busy={isRetrying}>
          {isRetrying ? 'Trying Again...' : 'Try Again'}
        </Button>
      }
    >
      {message}
    </Notice>
  );
}

interface ReplayKeyboardHelpModalProps {
  onClose: () => void;
}

export function ReplayKeyboardHelpModal({
  onClose,
}: ReplayKeyboardHelpModalProps): React.ReactElement {
  return (
    <ModalOverlay
      isOpen
      onClose={onClose}
      ariaLabelledBy="keyboard-shortcuts-title"
      className="flex max-w-md items-start gap-3 p-4"
    >
      <KeyboardShortcutsHelp className="min-w-0 flex-1" />
      <IconButton
        icon="close"
        label="Close keyboard shortcuts"
        onClick={onClose}
      />
    </ModalOverlay>
  );
}
