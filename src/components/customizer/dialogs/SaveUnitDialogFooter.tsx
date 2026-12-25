import type { ReactElement } from 'react';

import { Button } from '@/components/ui/Button';

export type SaveDialogStatus =
  | 'idle'
  | 'validating'
  | 'valid'
  | 'canonical-conflict'
  | 'custom-conflict'
  | 'error';

/** The dialog's status lines, which say why Save is off. */
export const SAVE_BLOCKED_ID = 'save-unit-status';

export function SaveDialogFooter({
  canSave,
  isSaving,
  handleSave,
  onCancel,
  status,
}: {
  canSave: boolean;
  isSaving: boolean;
  handleSave: () => void;
  onCancel: () => void;
  status: SaveDialogStatus;
}): ReactElement {
  return (
    <>
      <Button
        type="button"
        variant="ghost"
        onClick={onCancel}
        disabled={isSaving}
      >
        Cancel
      </Button>

      <Button
        type="button"
        variant="primary"
        onClick={handleSave}
        disabled={!canSave}
        aria-describedby={canSave ? undefined : SAVE_BLOCKED_ID}
      >
        {isSaving
          ? 'Saving...'
          : status === 'custom-conflict'
            ? 'Overwrite'
            : 'Save'}
      </Button>
    </>
  );
}
