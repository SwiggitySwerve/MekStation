/** Confirms a restore, and shows why the server refused one. */
import { Button } from '@/components/ui';
import { DialogTemplate } from '@/components/ui/DialogTemplate';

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
    <DialogTemplate
      isOpen
      onClose={cancel}
      preventClose={busy}
      title="Restore Version"
      footer={
        <div className="flex flex-wrap justify-end gap-2">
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
        </div>
      }
    >
      <p className="text-text-theme-primary text-sm">
        A new version is made from version {version}, and the current version{' '}
        {currentVersion} stays in the history.
      </p>
      {error && (
        <p
          role="alert"
          className="mt-3 text-sm [overflow-wrap:anywhere] text-red-400"
        >
          {error}
        </p>
      )}
    </DialogTemplate>
  );
}
