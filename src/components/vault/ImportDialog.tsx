/**
 * Import Dialog Component
 *
 * Dialog for importing bundles with preview, conflict resolution, and results.
 */

import React, { useCallback, useEffect, useRef } from 'react';

import type {
  IImportConflict,
  IImportHandlers,
  IImportResult,
} from '@/types/vault';

import { Button, Dialog, Notice } from '@/components/ui';
import { useVaultImport } from '@/hooks/useVaultImport';

import { ImportDialogSteps } from './ImportDialogSteps';

// =============================================================================
// Types
// =============================================================================

export interface ImportDialogProps<T> {
  /** Whether the dialog is open */
  isOpen: boolean;

  /** Close the dialog */
  onClose: () => void;

  /** Import handlers for the content type */
  handlers: IImportHandlers<T>;

  /** Callback when import completes successfully */
  onImportComplete?: (importedCount: number) => void;
}

// =============================================================================
// Component
// =============================================================================

export function ImportDialog<T>({
  isOpen,
  onClose,
  handlers,
  onImportComplete,
}: ImportDialogProps<T>): React.ReactElement | null {
  const fileInputRef = useRef<HTMLInputElement>(null);

  const {
    importing,
    preview,
    conflicts,
    result,
    error,
    step,
    selectFile,
    clearFile,
    importFile,
    resolveConflicts,
    reset,
  } = useVaultImport();

  // A parent may close the dialog without its buttons, so each closing clears it.
  useEffect(() => {
    if (!isOpen) reset();
  }, [isOpen, reset]);

  // A result that still lists conflicts is a question, not a finished import.
  const reportImport = useCallback(
    (importResult: IImportResult) => {
      if (importResult.success && !importResult.data.conflicts?.length) {
        onImportComplete?.(importResult.data.importedCount);
      }
    },
    [onImportComplete],
  );

  const handleImport = useCallback(async () => {
    reportImport(await importFile<T>(handlers));
  }, [importFile, handlers, reportImport]);

  const handleResolveConflicts = useCallback(
    async (resolutions: IImportConflict[]) => {
      reportImport(await resolveConflicts<T>(resolutions, handlers));
    },
    [resolveConflicts, handlers, reportImport],
  );

  // Only the buttons close it, never Escape or the backdrop.
  return (
    <Dialog
      isOpen={isOpen}
      onClose={onClose}
      preventClose
      hideCloseButton
      title="Import Bundle"
      footer={
        step === 'idle' || step === 'preview' ? (
          <Button onClick={onClose}>Cancel</Button>
        ) : step === 'complete' ? (
          <Button variant="primary" onClick={onClose}>
            Done
          </Button>
        ) : undefined
      }
    >
      <Notice>{error}</Notice>

      <ImportDialogSteps
        step={step}
        preview={preview}
        conflicts={conflicts}
        result={result}
        importing={importing}
        fileInputRef={fileInputRef}
        onSelectFile={selectFile}
        onClearFile={clearFile}
        onImport={handleImport}
        onResolveConflicts={handleResolveConflicts}
      />
    </Dialog>
  );
}

export default ImportDialog;
