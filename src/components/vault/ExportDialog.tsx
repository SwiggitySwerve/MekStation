/**
 * Export Dialog Component
 *
 * Dialog for exporting a unit as a shareable bundle.
 * The server signs them; an identity with a password needs it for that.
 */

import React, { useState, useCallback, useEffect, useId } from 'react';

import type { IExportableUnit } from '@/types/vault';

import { Button, Dialog, Input, Notice, Textarea } from '@/components/ui';
import { useVaultExport, type ExportOptions } from '@/hooks/useVaultExport';
import { useIdentitySelector } from '@/stores/useIdentityStore';

export interface ExportDialogProps {
  /** Whether the dialog is open */
  isOpen: boolean;

  /** Close the dialog */
  onClose: () => void;

  /** Unit to export */
  content: IExportableUnit;

  /** Callback when export completes successfully */
  onExportComplete?: () => void;

  /** Callback when the dialog unmounts mid-sign and the export is cancelled */
  onExportCancelled?: () => void;

  /**
   * Reports whether the dialog holds work that closing it would lose: a sign
   * in flight or a signed bundle not yet dismissed.
   */
  onKeepOpenChange?: (keepOpen: boolean) => void;
}

// =============================================================================
// Component
// =============================================================================

export function ExportDialog({
  isOpen,
  onClose,
  content,
  onExportComplete,
  onExportCancelled,
  onKeepOpenChange,
}: ExportDialogProps): React.ReactElement | null {
  const [description, setDescription] = useState('');
  const [password, setPassword] = useState('');
  const [copied, setCopied] = useState(false);
  const reasonId = useId();

  const publicIdentity = useIdentitySelector((state) => state.publicIdentity);
  const isUnlocked = useIdentitySelector((state) => state.isUnlocked);
  const asksPassword = useIdentitySelector((state) => state.asksPassword);
  const identityError = useIdentitySelector((state) => state.error);
  const ensureIdentity = useIdentitySelector((state) => state.ensureIdentity);
  useEffect(() => {
    if (isOpen && !isUnlocked) void ensureIdentity();
  }, [isOpen, isUnlocked, ensureIdentity]);
  const lacksPassword = asksPassword === true && !password;
  const {
    exporting,
    result,
    error,
    exportUnits,
    downloadResult,
    copyToClipboard,
    clear,
  } = useVaultExport();

  const keepOpen = exporting || result?.success === true;
  useEffect(() => {
    onKeepOpenChange?.(keepOpen);
  }, [keepOpen, onKeepOpenChange]);

  const handleExport = useCallback(async () => {
    if (lacksPassword) {
      return;
    }

    const options: ExportOptions = {
      description: description || undefined,
      password: password || undefined,
    };

    const exportResult = await exportUnits([content], options);

    if (exportResult.success) {
      setPassword(''); // Clear password after successful export
      onExportComplete?.();
    } else if (exportResult.error.cancelled) {
      onExportCancelled?.();
    }
  }, [
    content,
    description,
    password,
    lacksPassword,
    exportUnits,
    onExportComplete,
    onExportCancelled,
  ]);

  const handleDownload = useCallback(() => {
    downloadResult();
  }, [downloadResult]);

  const handleCopy = useCallback(async () => {
    await copyToClipboard();
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }, [copyToClipboard]);

  const handleClose = useCallback(() => {
    clear();
    setDescription('');
    setPassword('');
    setCopied(false);
    onClose();
  }, [clear, onClose]);

  if (!isOpen) return null;

  // Not unlocked state
  if (!isUnlocked || !publicIdentity) {
    return (
      <Dialog
        isOpen={isOpen}
        onClose={handleClose}
        title="Export unit"
        className="max-w-md"
        footer={<Button onClick={handleClose}>Close</Button>}
      >
        <Notice tone="info">
          {asksPassword
            ? 'You need to unlock your vault identity to export content.'
            : (identityError ?? 'Getting your identity ready...')}
        </Notice>
      </Dialog>
    );
  }

  // Export complete state
  if (result?.success) {
    return (
      <Dialog
        isOpen={isOpen}
        onClose={handleClose}
        title="Export Complete"
        className="max-w-md"
        footer={<Button onClick={handleClose}>Close</Button>}
      >
        <p className="text-text-theme-secondary mb-4">
          Successfully exported 1 unit.
        </p>
        <div className="flex flex-col gap-3">
          <Button variant="primary" onClick={handleDownload} fullWidth>
            Download File
          </Button>
          <Button onClick={handleCopy} fullWidth>
            {copied ? 'Copied!' : 'Copy to Clipboard'}
          </Button>
        </div>
      </Dialog>
    );
  }

  // Main export form
  return (
    <Dialog
      isOpen={isOpen}
      onClose={handleClose}
      title="Export 1 unit"
      className="max-w-md"
      preventClose={exporting}
      footer={
        <>
          {lacksPassword && (
            <p
              id={reasonId}
              className="text-text-theme-secondary mr-auto text-xs"
            >
              Enter your password to export.
            </p>
          )}
          <Button onClick={handleClose} disabled={exporting}>
            Cancel
          </Button>
          <Button
            variant="primary"
            onClick={handleExport}
            disabled={lacksPassword}
            aria-describedby={lacksPassword ? reasonId : undefined}
            isLoading={exporting}
          >
            {exporting ? 'Exporting...' : 'Export'}
          </Button>
        </>
      }
    >
      <Notice className="mb-4">{error}</Notice>

      <div className="space-y-4">
        <Textarea
          label="Description (Optional)"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="Add a description for this export..."
          rows={3}
        />

        {asksPassword && (
          <Input
            type="password"
            label="Password (Required to Sign)"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Enter your vault password"
          />
        )}

        <div className="text-text-theme-secondary text-sm">
          Signed by:{' '}
          <span className="text-text-theme-primary">
            {publicIdentity.displayName}
          </span>
          <br />
          Friend code:{' '}
          <span className="font-mono text-xs">{publicIdentity.friendCode}</span>
        </div>
      </div>
    </Dialog>
  );
}
