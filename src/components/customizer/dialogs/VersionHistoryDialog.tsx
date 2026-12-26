/**
 * Dialog for viewing unit version history and restoring a version into the draft.
 */

import React from 'react';

import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { IconButton } from '@/components/ui/IconButton';
import { LoadingState } from '@/components/ui/LoadingState';
import { LogRow, LogSign } from '@/components/ui/Log';
import { ModalOverlay } from '@/components/ui/ModalOverlay';
import { Notice } from '@/components/ui/Notice';
import { isAutomaticRevertNote } from '@/components/units/VersionHistory';
import { IVersionWithData } from '@/services/units/CustomUnitApiService';
import { IVersionMetadata } from '@/types/persistence/UnitPersistence';
import { getUnitEra } from '@/types/temporal/Era';
import { plural } from '@/utils/formatting/plural';
import {
  formatNativeUnitMass,
  getNativeMassLabel,
  smallSupportMassContextFromRecord,
  usesSmallSupportKilogramReadout,
} from '@/utils/physical/unitMassFormatting';

import { DerivedValue } from '../shared/EditorParts';
import { customizerStyles as cs } from '../styles';
import { useVersionHistoryDialog } from './useVersionHistoryDialog';

export interface VersionHistoryDialogProps {
  /** Whether dialog is open */
  isOpen: boolean;
  /** Unit ID to show history for */
  unitId: string;
  /** Unit name for display */
  unitName: string;
  /** Current version number */
  currentVersion: number;
  /** Called when dialog is closed */
  onClose: () => void;
  /** Restore the selected version into the bound draft; library versions stay immutable. */
  onRestoreDraft: (version: number) => Promise<void>;
}

function formatDate(isoString: string) {
  const date = new Date(isoString);
  return date.toLocaleString(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
}

function getPreviewSummary(previewData: IVersionWithData) {
  const unitData = previewData.data;
  const rulesLevel = 'rulesLevel' in unitData ? unitData.rulesLevel : undefined;
  const equipment = 'equipment' in unitData ? unitData.equipment : undefined;
  const equipmentArr = Array.isArray(equipment) ? equipment : undefined;
  const kilogramStandard = usesSmallSupportKilogramReadout(
    smallSupportMassContextFromRecord(unitData),
  );

  return {
    era: String(
      getUnitEra(
        'year' in unitData ? unitData.year : undefined,
        'era' in unitData ? unitData.era : undefined,
      ) ?? 'N/A',
    ),
    equipmentCount: equipmentArr?.length ?? 0,
    hasEquipment: Boolean(equipmentArr),
    massLabel: getNativeMassLabel(kilogramStandard),
    rulesLevel: String(rulesLevel ?? 'N/A'),
    techBase: String(unitData.techBase ?? 'N/A'),
    tonnage:
      typeof unitData.tonnage === 'number' && Number.isFinite(unitData.tonnage)
        ? formatNativeUnitMass(unitData.tonnage, { kilogramStandard })
        : 'N/A',
  };
}

function VersionList({
  currentLabel,
  currentVersion,
  error,
  isLoading,
  selectedVersion,
  setSelectedVersion,
  versions,
}: {
  currentLabel: string;
  currentVersion: number;
  error: string | null;
  isLoading: boolean;
  selectedVersion: number | null;
  setSelectedVersion: (version: number) => void;
  versions: readonly IVersionMetadata[];
}) {
  if (isLoading) {
    return <LoadingState message="Loading..." />;
  }

  if (error || versions.length === 0) {
    return (
      <div className="p-4">
        {error ? (
          <Notice>{error}</Notice>
        ) : (
          <EmptyState title="No version history" />
        )}
      </div>
    );
  }

  return (
    <div className="divide-border-theme-subtle divide-y">
      {versions.map((version) => (
        <VersionListItem
          currentLabel={currentLabel}
          currentVersion={currentVersion}
          isSelected={selectedVersion === version.version}
          key={version.version}
          onSelect={setSelectedVersion}
          version={version}
        />
      ))}
    </div>
  );
}

function VersionListItem({
  currentLabel,
  currentVersion,
  isSelected,
  onSelect,
  version,
}: {
  currentLabel: string;
  currentVersion: number;
  isSelected: boolean;
  onSelect: (version: number) => void;
  version: IVersionMetadata;
}) {
  return (
    <LogRow
      current={isSelected}
      onSelect={() => onSelect(version.version)}
      text={
        <>
          <span className="font-semibold">v{version.version}</span>{' '}
          {version.version === currentVersion && (
            <span title={currentLabel}>
              <LogSign
                icon="save"
                word={currentLabel}
                className="text-green-400"
              />
            </span>
          )}{' '}
          {isAutomaticRevertNote(version) ? (
            // The note only says what the icon does, so it is the icon's word.
            <span title={version.notes ?? undefined}>
              <LogSign
                icon="undo"
                word="Reverted from version"
                className="text-accent"
              />{' '}
              {version.revertSource}
            </span>
          ) : (
            <>
              {version.revertSource && (
                <span title="Reverted">
                  <LogSign
                    icon="undo"
                    word="Reverted"
                    className="text-accent"
                  />
                </span>
              )}{' '}
              <span className="text-text-theme-secondary">{version.notes}</span>
            </>
          )}
        </>
      }
      result={
        <span className="text-text-theme-secondary text-xs">
          {formatDate(version.savedAt)}
        </span>
      }
    />
  );
}

function VersionPreview({
  isLoadingPreview,
  previewData,
  previewError,
  selectedVersion,
}: {
  isLoadingPreview: boolean;
  previewData: IVersionWithData | null;
  previewError: string | null;
  selectedVersion: number | null;
}) {
  if (selectedVersion === null) {
    return <EmptyState title="Select a version to preview" />;
  }

  if (isLoadingPreview) {
    return <LoadingState message="Loading preview..." />;
  }

  if (previewError || !previewData) {
    return <Notice>{previewError ?? 'Failed to load preview'}</Notice>;
  }

  return <PreviewDetails previewData={previewData} />;
}

function PreviewDetails({ previewData }: { previewData: IVersionWithData }) {
  const summary = getPreviewSummary(previewData);

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h4 className="text-text-theme-primary font-medium">
          Version {previewData.version} Details
        </h4>
        <span className="text-text-theme-secondary text-sm">
          Saved {formatDate(previewData.savedAt)}
        </span>
      </div>

      {previewData.notes && (
        <DerivedValue label="Notes">{previewData.notes}</DerivedValue>
      )}

      {previewData.revertSource && (
        <Notice tone="warning">
          This version was created by reverting from version{' '}
          {previewData.revertSource}
        </Notice>
      )}

      <div className="grid grid-cols-2 gap-4">
        <DerivedValue label={summary.massLabel}>{summary.tonnage}</DerivedValue>
        <DerivedValue label="Tech Base">{summary.techBase}</DerivedValue>
        <DerivedValue label="Era">{summary.era}</DerivedValue>
        <DerivedValue label="Rules Level">{summary.rulesLevel}</DerivedValue>
      </div>

      {summary.hasEquipment && (
        <DerivedValue label="Equipment">
          {plural(summary.equipmentCount, 'item')}
        </DerivedValue>
      )}
    </div>
  );
}

export function VersionHistoryDialog({
  isOpen,
  unitId,
  unitName,
  currentVersion,
  onClose,
  onRestoreDraft,
}: VersionHistoryDialogProps): React.ReactElement {
  const {
    versions,
    selectedVersion,
    setSelectedVersion,
    previewData,
    previewError,
    isLoading,
    isLoadingPreview,
    isRestoring,
    error,
    confirmError,
    handleConfirm,
  } = useVersionHistoryDialog({
    isOpen,
    unitId,
    onClose,
    onRestoreDraft,
  });

  return (
    <ModalOverlay
      isOpen={isOpen}
      onClose={onClose}
      className="mx-4 flex max-h-[80vh] w-full max-w-4xl min-w-0 flex-col"
    >
      <div className={cs.dialog.header}>
        <div>
          <h3 className={cs.dialog.headerTitle}>Version History</h3>
          <p className={cs.dialog.headerSubtitle}>{unitName}</p>
        </div>
        <IconButton icon="close" label="Close dialog" onClick={onClose} />
      </div>

      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden sm:flex-row">
        <div className="border-border-theme-subtle max-h-48 overflow-auto border-b sm:max-h-none sm:w-1/3 sm:border-r sm:border-b-0">
          <VersionList
            currentLabel="Last Saved"
            currentVersion={currentVersion}
            error={error}
            isLoading={isLoading}
            selectedVersion={selectedVersion}
            setSelectedVersion={setSelectedVersion}
            versions={versions}
          />
        </div>

        <div className="min-h-0 min-w-0 flex-1 overflow-auto p-4">
          <VersionPreview
            isLoadingPreview={isLoadingPreview}
            previewData={previewData}
            previewError={previewError}
            selectedVersion={selectedVersion}
          />
        </div>
      </div>

      <div className={`${cs.dialog.footerBetween} flex-wrap gap-2`}>
        <div className="min-w-0">
          <span className="text-text-theme-secondary text-sm">
            {versions.length} version{versions.length !== 1 ? 's' : ''}{' '}
            available
          </span>
          <p className="text-text-theme-muted text-xs">
            Restore changes this draft. Save to library to create a new version.
          </p>
          <Notice>{confirmError}</Notice>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>
            Close
          </Button>
          <Button
            type="button"
            variant="primary"
            onClick={() => {
              void handleConfirm();
            }}
            disabled={!selectedVersion}
            isLoading={isRestoring}
            className="min-w-[120px]"
          >
            {isRestoring
              ? 'Restoring...'
              : `Restore v${selectedVersion || '?'} into Draft`}
          </Button>
        </div>
      </div>
    </ModalOverlay>
  );
}
