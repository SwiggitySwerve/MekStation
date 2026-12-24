/**
 * Unsaved Changes Dialog Component
 *
 * Confirmation dialog for closing tabs with unsaved changes.
 * Matches MegaMekLab's "Save Unit Before Proceeding?" dialog style.
 */

import React from 'react';

import { Button } from '@/components/ui/Button';
import { Dialog } from '@/components/ui/Dialog';
import { Notice } from '@/components/ui/Notice';

interface UnsavedChangesDialogProps {
  /** Whether dialog is open */
  isOpen: boolean;
  /** Unit name */
  unitName: string;
  /** Called when dialog is closed (Cancel) */
  onClose: () => void;
  /** Called when user confirms discard (No - don't save) */
  onDiscard: () => void;
  /** Called when user chooses to save (Yes - save first) */
  onSave?: () => void;
}

/**
 * Unsaved changes warning dialog
 *
 * Three options like MegaMekLab:
 * - Yes: Save the unit first, then proceed
 * - No: Discard changes and proceed
 * - Cancel: Go back, don't close
 */
export function UnsavedChangesDialog({
  isOpen,
  unitName,
  onClose,
  onDiscard,
  onSave,
}: UnsavedChangesDialogProps): React.ReactElement {
  return (
    <Dialog
      isOpen={isOpen}
      onClose={onClose}
      title="Save Unit Before Proceeding?"
      className="mx-4 w-full max-w-md"
      footer={
        <>
          {onSave && (
            <Button
              type="button"
              variant="primary"
              onClick={onSave}
              className="min-w-[80px]"
            >
              Yes
            </Button>
          )}
          <Button type="button" onClick={onDiscard} className="min-w-[80px]">
            No
          </Button>
          <Button
            type="button"
            variant="ghost"
            onClick={onClose}
            className="min-w-[80px]"
          >
            Cancel
          </Button>
        </>
      }
    >
      <Notice tone="warning">
        <p>All unsaved changes in the current unit will be discarded.</p>
        <p className="mt-1">Save the unit first?</p>
        {unitName && (
          <p className="text-text-theme-muted mt-2 font-mono">
            Unit: {unitName}
          </p>
        )}
      </Notice>
    </Dialog>
  );
}
