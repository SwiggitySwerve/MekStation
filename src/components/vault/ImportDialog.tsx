/**
 * Import Dialog Component
 *
 * Dialog for importing bundles with preview, conflict resolution, and results.
 */

import React, { useCallback, useRef } from 'react';

import type { IImportConflict, IImportHandlers } from '@/types/vault';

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

  const handleImport = useCallback(async () => {
    const importResult = await importFile<T>(handlers);
    if (importResult.success) {
      onImportComplete?.(importResult.data.importedCount);
    }
  }, [importFile, handlers, onImportComplete]);

  const handleResolveConflicts = useCallback(
    async (resolutions: IImportConflict[]) => {
      const importResult = await resolveConflicts<T>(resolutions, handlers);
      if (importResult.success) {
        onImportComplete?.(importResult.data.importedCount);
      }
    },
    [resolveConflicts, handlers, onImportComplete],
  );

  const handleClose = useCallback(() => {
    reset();
    onClose();
  }, [reset, onClose]);

  // Only the buttons close it, never Escape or the backdrop.
  return (
    <Dialog
      isOpen={isOpen}
      onClose={handleClose}
      preventClose
      hideCloseButton
      title="Import Bundle"
      footer={
        step === 'idle' || step === 'preview' ? (
          <Button onClick={handleClose}>Cancel</Button>
        ) : step === 'complete' ? (
          <Button variant="primary" onClick={handleClose}>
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
