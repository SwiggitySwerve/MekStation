import type { ReactElement } from 'react';

import type { INameValidationResult } from '@/services/units/UnitNameValidator';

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
  handleSaveAsNew,
  onCancel,
  status,
  validationResult,
}: {
  canSave: boolean;
  isSaving: boolean;
  handleSave: () => void;
  handleSaveAsNew: () => void;
  onCancel: () => void;
  status: SaveDialogStatus;
  validationResult: INameValidationResult | null;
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

      {status === 'custom-conflict' && validationResult?.suggestedName && (
        <Button type="button" onClick={handleSaveAsNew} disabled={isSaving}>
          Save As New
        </Button>
      )}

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
