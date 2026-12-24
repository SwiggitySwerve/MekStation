/** Confirms a restore, and shows why the server refused one. */
import { Button, Notice } from '@/components/ui';
import { Dialog } from '@/components/ui/Dialog';

import type { IRestoreVersion } from './useVersionHistory';

export interface IVersionHistoryRestoreDialogProps {
  /** Closed while it has no target version. */
  readonly restore: IRestoreVersion;
  readonly currentVersion: number;
}

export function VersionHistoryRestoreDialog({
  restore,
  currentVersion,
}: IVersionHistoryRestoreDialogProps): React.ReactElement | null {
  const { target: version, busy, error, confirm, cancel } = restore;
  if (version === null) return null;
  return (
    <Dialog
      isOpen
      onClose={cancel}
      preventClose={busy}
      title="Restore Version"
      footer={
        <>
          <Button
            type="button"
            variant="secondary"
            disabled={busy}
            onClick={cancel}
          >
            Cancel
          </Button>
          <Button
            type="button"
            variant="primary"
            isLoading={busy}
            onClick={() => void confirm()}
          >
            Restore Version {version}
          </Button>
        </>
      }
    >
      <p className="text-text-theme-primary text-sm">
        A new version is made from version {version}, and the current version{' '}
        {currentVersion} stays in the history.
      </p>
      <Notice className="mt-3">{error}</Notice>
    </Dialog>
  );
}
