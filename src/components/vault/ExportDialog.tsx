/**
 * Export Dialog Component
 *
 * Dialog for exporting units, pilots, or forces as shareable bundles.
 * The server signs them; an identity with a password needs it for that.
 */

import React, { useState, useCallback, useEffect, useId } from 'react';

import type {
  IExportableUnit,
  IExportablePilot,
  IExportableForce,
  IExportResult,
} from '@/types/vault';

import { Button, Dialog, Input, Notice, Textarea } from '@/components/ui';
import { useVaultExport, type ExportOptions } from '@/hooks/useVaultExport';
import { useIdentitySelector } from '@/stores/useIdentityStore';

// =============================================================================
// Types
// =============================================================================

export type ExportContentType =
  | 'unit'
  | 'units'
  | 'pilot'
  | 'pilots'
  | 'force'
  | 'forces';

export interface ExportDialogProps {
  /** Whether the dialog is open */
  isOpen: boolean;

  /** Close the dialog */
  onClose: () => void;

  /** Type of content being exported */
  contentType: ExportContentType;

  /** Content to export */
  content:
    | IExportableUnit
    | IExportableUnit[]
    | IExportablePilot
    | IExportablePilot[]
    | IExportableForce
    | IExportableForce[];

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

interface ExportContentHandlers {
  exportUnits: (
    units: IExportableUnit[],
    options: ExportOptions,
  ) => Promise<IExportResult>;
  exportPilots: (
    pilots: IExportablePilot[],
    options: ExportOptions,
  ) => Promise<IExportResult>;
  exportForces: (
    forces: IExportableForce[],
    options: ExportOptions,
  ) => Promise<IExportResult>;
}

function normalizeToArray<T>(item: T | T[]): T[] {
  return Array.isArray(item) ? item : [item];
}

async function exportDialogContent(
  contentType: ExportContentType,
  content: ExportDialogProps['content'],
  options: ExportOptions,
  handlers: ExportContentHandlers,
): Promise<IExportResult | undefined> {
  switch (contentType) {
    case 'unit':
    case 'units':
      return handlers.exportUnits(
        normalizeToArray(content as IExportableUnit | IExportableUnit[]),
        options,
      );
    case 'pilot':
    case 'pilots':
      return handlers.exportPilots(
        normalizeToArray(content as IExportablePilot | IExportablePilot[]),
        options,
      );
    case 'force':
    case 'forces':
      return handlers.exportForces(
        normalizeToArray(content as IExportableForce | IExportableForce[]),
        options,
      );
  }
}

// =============================================================================
// Component
// =============================================================================

export function ExportDialog({
  isOpen,
  onClose,
  contentType,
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
    exportPilots,
    exportForces,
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

    const exportResult = await exportDialogContent(
      contentType,
      content,
      options,
      {
        exportUnits,
        exportPilots,
        exportForces,
      },
    );

    if (exportResult?.success) {
      setPassword(''); // Clear password after successful export
      onExportComplete?.();
    } else if (exportResult?.error.cancelled) {
      onExportCancelled?.();
    }
  }, [
    contentType,
    content,
    description,
    password,
    lacksPassword,
    exportUnits,
    exportPilots,
    exportForces,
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

  const itemCount = Array.isArray(content) ? content.length : 1;
  const contentLabel = contentType.replace(/s$/, '');

  // Not unlocked state
  if (!isUnlocked || !publicIdentity) {
    return (
      <Dialog
        isOpen={isOpen}
        onClose={handleClose}
        title={`Export ${contentLabel}`}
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
          Successfully exported {itemCount}{' '}
          {itemCount === 1 ? contentLabel : `${contentLabel}s`}.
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
      title={`Export ${itemCount} ${itemCount === 1 ? contentLabel : `${contentLabel}s`}`}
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
