import React, { useState } from 'react';

import type {
  BundlePreview,
  UseVaultImportState,
} from '@/hooks/useVaultImport';
import type { IImportConflict, IImportResult } from '@/types/vault';

import { Button, LoadingState, Notice, Select } from '@/components/ui';
import { AppIcon } from '@/components/ui/AppIcon';

type ImportStep = UseVaultImportState['step'];

interface ImportDialogStepsProps {
  step: ImportStep;
  preview: BundlePreview | null;
  conflicts: IImportConflict[];
  result: IImportResult | null;
  importing: boolean;
  fileInputRef: React.RefObject<HTMLInputElement | null>;
  onSelectFile: (file: File) => void | Promise<void>;
  onClearFile: () => void;
  onImport: () => void | Promise<void>;
  onResolveConflicts: (resolutions: IImportConflict[]) => void | Promise<void>;
}

export function ImportDialogSteps({
  step,
  preview,
  conflicts,
  result,
  importing,
  fileInputRef,
  onSelectFile,
  onClearFile,
  onImport,
  onResolveConflicts,
}: ImportDialogStepsProps): React.ReactElement | null {
  switch (step) {
    case 'idle':
      return (
        <FileSelectionStep
          fileInputRef={fileInputRef}
          onSelectFile={onSelectFile}
        />
      );
    case 'preview':
      return preview ? (
        <PreviewStep
          preview={preview}
          importing={importing}
          onClearFile={onClearFile}
          onImport={onImport}
        />
      ) : null;
    case 'conflicts':
      return conflicts.length > 0 ? (
        <ConflictResolver
          conflicts={conflicts}
          onResolve={onResolveConflicts}
          onCancel={onClearFile}
        />
      ) : null;
    case 'importing':
      return <LoadingState message="Importing..." />;
    case 'complete':
      return result ? <CompleteStep result={result} /> : null;
  }
}

interface FileSelectionStepProps {
  fileInputRef: React.RefObject<HTMLInputElement | null>;
  onSelectFile: (file: File) => void | Promise<void>;
}

function FileSelectionStep({
  fileInputRef,
  onSelectFile,
}: FileSelectionStepProps): React.ReactElement {
  const handleFileSelect = (event: React.ChangeEvent<HTMLInputElement>) => {
    const selectedFile = event.target.files?.[0];
    if (selectedFile) {
      onSelectFile(selectedFile);
    }
  };

  const handleDrop = (event: React.DragEvent) => {
    event.preventDefault();
    const droppedFile = event.dataTransfer.files[0];
    if (droppedFile) {
      onSelectFile(droppedFile);
    }
  };

  const handleDragOver = (event: React.DragEvent) => {
    event.preventDefault();
  };

  return (
    <div
      className="border-border-theme-strong hover:border-border-theme-strong cursor-pointer rounded-lg border-2 border-dashed p-8 text-center transition-colors"
      onClick={() => fileInputRef.current?.click()}
      onDrop={handleDrop}
      onDragOver={handleDragOver}
    >
      <input
        ref={fileInputRef}
        type="file"
        accept=".mekbundle,.json"
        onChange={handleFileSelect}
        className="hidden"
      />
      <div className="text-text-theme-secondary">
        <AppIcon
          name="upload"
          size="hero"
          className="mb-2"
          aria-hidden="true"
        />
        <p>Drop a .mekbundle file here</p>
        <p className="mt-1 text-sm">or click to select</p>
      </div>
    </div>
  );
}

interface PreviewStepProps {
  preview: BundlePreview;
  importing: boolean;
  onClearFile: () => void;
  onImport: () => void | Promise<void>;
}

function PreviewStep({
  preview,
  importing,
  onClearFile,
  onImport,
}: PreviewStepProps): React.ReactElement {
  if (!preview.valid) {
    return (
      <Notice
        title="Invalid Bundle"
        action={<Button onClick={onClearFile}>Try Another File</Button>}
      >
        {preview.error}
      </Notice>
    );
  }

  return (
    <div className="space-y-4">
      <div className="bg-surface-raised rounded-lg p-4">
        <h3 className="text-text-theme-primary mb-2 font-medium">
          Bundle Preview
        </h3>
        <dl className="space-y-1 text-sm">
          <div className="flex justify-between">
            <dt className="text-text-theme-secondary">Content Type:</dt>
            <dd className="text-text-theme-primary capitalize">
              {preview.contentType}
            </dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-text-theme-secondary">Items:</dt>
            <dd className="text-text-theme-primary">{preview.itemCount}</dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-text-theme-secondary">Author:</dt>
            <dd className="text-text-theme-primary">{preview.authorName}</dd>
          </div>
          {preview.description && (
            <div className="flex justify-between">
              <dt className="text-text-theme-secondary">Description:</dt>
              <dd className="text-text-theme-primary">{preview.description}</dd>
            </div>
          )}
          {preview.createdAt && (
            <div className="flex justify-between">
              <dt className="text-text-theme-secondary">Created:</dt>
              <dd className="text-text-theme-primary">
                {new Date(preview.createdAt).toLocaleDateString()}
              </dd>
            </div>
          )}
        </dl>
      </div>

      <div className="flex gap-3">
        <Button onClick={onClearFile} className="flex-1">
          Select Different File
        </Button>
        <Button
          variant="primary"
          onClick={onImport}
          isLoading={importing}
          className="flex-1"
        >
          {importing ? 'Importing...' : 'Import'}
        </Button>
      </div>
    </div>
  );
}

interface CompleteStepProps {
  result: IImportResult;
}

function CompleteStep({ result }: CompleteStepProps): React.ReactElement {
  return (
    <div className="py-4 text-center">
      <AppIcon
        name="check"
        size="hero"
        className="mb-4 text-green-400"
        aria-hidden="true"
      />
      <h3 className="text-text-theme-primary mb-2 font-medium">
        Import Complete
      </h3>
      <div className="text-text-theme-secondary space-y-1">
        <p>Imported: {result.success ? result.data.importedCount : 0}</p>
        {result.success && result.data.skippedCount > 0 && (
          <p>Skipped: {result.data.skippedCount}</p>
        )}
        {result.success && result.data.replacedCount > 0 && (
          <p>Replaced: {result.data.replacedCount}</p>
        )}
      </div>
    </div>
  );
}

interface ConflictResolverProps {
  conflicts: IImportConflict[];
  onResolve: (resolutions: IImportConflict[]) => void | Promise<void>;
  onCancel: () => void;
}

function ConflictResolver({
  conflicts,
  onResolve,
  onCancel,
}: ConflictResolverProps): React.ReactElement {
  const [resolutions, setResolutions] = useState<IImportConflict[]>(conflicts);

  const handleResolutionChange = (
    index: number,
    resolution: IImportConflict['resolution'],
  ) => {
    const updated = [...resolutions];
    updated[index] = { ...updated[index], resolution };
    setResolutions(updated);
  };

  const handleApply = () => {
    onResolve(resolutions);
  };

  return (
    <div className="space-y-4">
      <p className="text-text-theme-secondary">
        {conflicts.length} conflict{conflicts.length > 1 ? 's' : ''} found.
        Choose how to handle each:
      </p>

      <div className="max-h-64 space-y-3 overflow-y-auto">
        {resolutions.map((conflict, index) => (
          <div
            key={conflict.bundleItemId}
            className="bg-surface-raised rounded-lg p-3"
          >
            <div className="text-text-theme-primary mb-2 font-medium">
              {conflict.bundleItemName}
            </div>
            <div className="text-text-theme-secondary mb-2 text-sm">
              Conflicts with: {conflict.existingItemName}
            </div>
            <Select
              aria-label={`Resolution for ${conflict.bundleItemName}`}
              variant="compact"
              value={conflict.resolution}
              onChange={(event) =>
                handleResolutionChange(
                  index,
                  event.target.value as IImportConflict['resolution'],
                )
              }
              options={[
                { value: 'skip', label: 'Skip (Keep Existing)' },
                { value: 'replace', label: 'Replace Existing' },
                { value: 'rename', label: 'Import as Copy' },
                { value: 'keep_both', label: 'Keep Both' },
              ]}
            />
          </div>
        ))}
      </div>

      <div className="flex gap-3">
        <Button onClick={onCancel} className="flex-1">
          Cancel
        </Button>
        <Button variant="primary" onClick={handleApply} className="flex-1">
          Apply & Import
        </Button>
      </div>
    </div>
  );
}
