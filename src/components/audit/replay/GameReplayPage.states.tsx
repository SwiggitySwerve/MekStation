import { KeyboardShortcutsHelp } from '@/components/audit/replay';
import {
  BattleAction,
  BattleDialog,
  BattleRow,
} from '@/components/gameplay/compactBattle/BattleWindow';
import { LoadingState } from '@/components/ui';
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
    <BattleRow role="alert">
      <span>{message}</span>
      <BattleAction
        icon="refresh"
        onClick={onRetry}
        disabled={isRetrying}
        aria-busy={isRetrying}
        label={isRetrying ? 'Trying Again...' : 'Try Again'}
      />
    </BattleRow>
  );
}

interface ReplayKeyboardHelpModalProps {
  onClose: () => void;
}

export function ReplayKeyboardHelpModal({
  onClose,
}: ReplayKeyboardHelpModalProps): React.ReactElement {
  return (
    <BattleDialog at="playback" label="Keyboard Shortcuts" onCancel={onClose}>
      <div data-battle-scroll="" className="flex items-start gap-2">
        <KeyboardShortcutsHelp className="min-w-0 flex-1" />
        <BattleAction
          icon="close"
          label="Close Keyboard Shortcuts"
          onClick={onClose}
        />
      </div>
    </BattleDialog>
  );
}
