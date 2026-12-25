import dynamic from 'next/dynamic';
import React, { useState, type ComponentType } from 'react';
import { createPortal } from 'react-dom';

import type { ConstructionValidationState } from '@/components/customizer/dialogs/SaveUnitDialogConstructionStatus';
import type { ExportDialogProps } from '@/components/vault/ExportDialog';
import type { ImportDialogProps } from '@/components/vault/ImportDialog';
import type { IExportableUnit } from '@/types/vault';

import {
  SaveUnitDialog,
  type SaveUnitDialogProps,
} from '@/components/customizer/dialogs/SaveUnitDialog';
import { UnitLoadDialog } from '@/components/customizer/dialogs/UnitLoadDialog';
import { UnsavedChangesDialog } from '@/components/customizer/dialogs/UnsavedChangesDialog';
import { usePageMenuCommand } from '@/components/desktop/pageMenuCommands';
import { useToast } from '@/components/shared/Toast';
import {
  useEquipmentRegistry,
  type EquipmentRegistryStatus,
} from '@/hooks/useEquipmentRegistry';
import { useUnitLoadDiagnostics } from '@/hooks/useUnitLoadDiagnostics';
import { useUnitValidation } from '@/hooks/useUnitValidation';
import { getStoreForUnitType } from '@/services/units/unitLoaderService/definitionTypes';
import { BattleMechIntroductionYear } from '@/services/validation/rules/battlemech/BattleMechIntroductionYear';
import { getUnitStore } from '@/stores/unitStoreRegistry';
import { useTabManagerStore } from '@/stores/useTabManagerStore';
import { UnitStoreContext } from '@/stores/useUnitStore';

import { CustomizerCommandBar } from '../CustomizerCommandBar';
import { UnitEditControls } from '../shared/UnitEditControls';
import { UnitEditStatusSlotContext } from '../shared/UnitEditStatusSlot';
import { UnitSaveAction } from '../shared/UnitSaveSummary';
import { getEquipmentDataUnavailableDetail } from '../shared/unitStatStatus';
import { DismissUnitLoadConfirmation } from '../shared/useUnitLoadFeedback';

// Lazy-load the two heaviest vault dialogs (~360 + ~300 LOC pulling
// CSV/JSON parsers, Zod, and Toast plumbing). They only mount when
// the user opens the Export / Import flow, so deferring their bundle
// until then trims the customizer's initial JS without changing
// behavior. `ssr: false` because the dialogs are client-only React
// surfaces that depend on the toast portal.
//
// `next/dynamic` erases generics, so the ImportDialog wrapper is cast
// to the concrete `ImportDialogProps<IExportableUnit>` shape used at
// the single call site below. If a future caller needs a different
// `T`, lift the dynamic import to that caller's module.
const ExportDialog: ComponentType<ExportDialogProps> = dynamic(
  () => import('@/components/vault/ExportDialog').then((m) => m.ExportDialog),
  { ssr: false },
);
const ImportDialog: ComponentType<ImportDialogProps<IExportableUnit>> = dynamic(
  () =>
    import('@/components/vault/ImportDialog').then(
      (m) =>
        m.ImportDialog as ComponentType<ImportDialogProps<IExportableUnit>>,
    ),
  { ssr: false },
);

import { useCampaignCustomizerSession } from '../campaign/CampaignCustomizerSessionContext';
import { MultiUnitTabsEmptyState } from './MultiUnitTabsEmptyState';
import { getLibrarySaveStore } from './MultiUnitTabsUnitState';
import { NewTabModal } from './NewTabModal';
import { BLANK_MECH } from './NewTabModal.constants';
import { SavedHistoryDialog } from './SavedHistoryDialog';
import { TabBar } from './TabBar';
import { getLibrarySaveReadiness } from './unitLibrarySave';
import { useMultiUnitTabsController } from './useMultiUnitTabsController';

interface MultiUnitTabsProps {
  children: React.ReactNode;
  className?: string;
}

type TargetedSaveUnitDialogProps = Omit<
  SaveUnitDialogProps,
  | 'constructionValidation'
  | 'unrecoveredCriticalSlots'
  | 'criticalSlotSource'
  | 'armorSaveLoss'
  | 'lossTrackingUnknown'
  | 'isRefreshingLossDiagnostics'
>;

interface SaveCatalogGate {
  status: EquipmentRegistryStatus;
  /** Why a failed catalog blocks the save, or null. */
  blockedReason: string | null;
}

/** A loading catalog holds the click; a failed one blocks it with the load error. */
function withSaveCatalogGate(
  validation: ConstructionValidationState,
  catalog: SaveCatalogGate,
): ConstructionValidationState {
  return {
    ...validation,
    isLoading: validation.isLoading || catalog.status === 'loading',
    isValid: validation.isValid && catalog.blockedReason === null,
    blockedReason: catalog.blockedReason ?? validation.blockedReason,
  };
}

/**
 * A year error informs and never refuses a save: published designs have one
 * too (Zeus-X ZEU-X, 3054, carries CASE II of 3064) and must save as a copy.
 */
const SAVE_VALIDATION = { skipRules: [BattleMechIntroductionYear.id] };

function StoreValidatedSaveUnitDialog({
  catalog,
  ...props
}: TargetedSaveUnitDialogProps & {
  catalog: SaveCatalogGate;
}): React.ReactElement {
  const constructionValidation = useUnitValidation(SAVE_VALIDATION);
  const { entries, isRefreshing, source, armorSaveLoss } =
    useUnitLoadDiagnostics();
  return (
    <SaveUnitDialog
      {...props}
      constructionValidation={withSaveCatalogGate(
        constructionValidation,
        catalog,
      )}
      unrecoveredCriticalSlots={entries}
      criticalSlotSource={source}
      armorSaveLoss={armorSaveLoss}
      lossTrackingUnknown={entries === undefined}
      isRefreshingLossDiagnostics={isRefreshing}
    />
  );
}

export function TargetedSaveUnitDialog(
  props: TargetedSaveUnitDialogProps,
): React.ReactElement {
  const unitType = useTabManagerStore(
    (s) => s.tabs.find((tab) => tab.id === props.currentUnitId)?.unitType,
  );
  // This dialog is the only way into a library write. A reloaded draft can be
  // saved before the equipment catalog loads, and the writer resolves native
  // ammunition tokens through it, so a click waits until it is ready. A failed
  // catalog never becomes ready, so it blocks the save instead of holding it.
  const { status: catalogStatus, error: catalogError } = useEquipmentRegistry();
  const catalog: SaveCatalogGate = {
    status: catalogStatus,
    blockedReason:
      catalogStatus === 'failed'
        ? getEquipmentDataUnavailableDetail(catalogError?.message)
        : null,
  };
  const state =
    props.isOpen && props.currentUnitId
      ? getLibrarySaveStore(props.currentUnitId, unitType)?.getState()
      : undefined;
  // The closed and native branches render the same element type in the same
  // place; a key per open session gives each opening a fresh dialog, so its
  // first paint already shows this unit's names, never the previous state.
  const session = props.isOpen ? `open:${props.currentUnitId ?? ''}` : 'closed';
  if (props.currentUnitId && state && !('configuration' in state)) {
    // Native saves use the validated editor/contract serializers. Construction
    // diagnostics in the native editors remain separate from persistence.
    const readiness = getLibrarySaveReadiness(props.currentUnitId, unitType);
    return (
      <SaveUnitDialog
        key={session}
        {...props}
        constructionValidation={withSaveCatalogGate(
          {
            ...readiness,
            isLoading: false,
            isValidating: false,
          },
          catalog,
        )}
      />
    );
  }
  const targetStore = props.currentUnitId
    ? getUnitStore(props.currentUnitId)
    : undefined;

  if (!targetStore) {
    return (
      <SaveUnitDialog
        key={session}
        {...props}
        constructionValidation={{
          isValid: false,
          isLoading: false,
          isValidating: false,
          errorCount: 1,
        }}
      />
    );
  }

  return (
    <UnitStoreContext.Provider value={targetStore}>
      <StoreValidatedSaveUnitDialog {...props} catalog={catalog} />
    </UnitStoreContext.Provider>
  );
}

export function MultiUnitTabs({
  children,
  className = '',
}: MultiUnitTabsProps): React.ReactElement {
  const { showToast } = useToast();
  const [editStatusHost, setEditStatusHost] = useState<HTMLElement | null>(
    null,
  );
  const {
    tabs,
    activeTabId,
    isLoading,
    isNewTabModalOpen,
    closeDialog,
    saveDialog,
    isSaving,
    librarySaveDisabledReason,
    savedHistoryDisabledReason,
    isLoadDialogOpen,
    isLoadingUnit,
    unitLoadError,
    cancelPendingLoad,
    canExport,
    exportSession,
    isImportDialogOpen,
    tabBarTabs,
    unitImportHandlers,
    selectTab,
    closeTab,
    renameTab,
    openNewTabModal,
    closeNewTabModal,
    openLoadDialog,
    closeLoadDialog,
    openExportDialog,
    closeExportDialog,
    setExportKeepOpen,
    openImportDialog,
    closeImportDialog,
    openSaveDialog,
    openSavedHistory,
    createNewUnit,
    duplicateActiveUnit,
    handleLoadUnit,
    dismissLoadConfirmation,
    handleCloseDialogCancel,
    handleCloseDialogDiscard,
    handleCloseDialogSave,
    handleSaveDialogCancel,
    handleSaveDialogSave,
    handleImportComplete,
    historyDialog,
    closeHistoryDialog,
    restoreHistoryVersion,
  } = useMultiUnitTabsController();

  const campaign = useCampaignCustomizerSession();
  const activeUnitType = tabs.find((tab) => tab.id === activeTabId)?.unitType;
  const canDuplicate =
    !campaign &&
    activeTabId &&
    activeUnitType &&
    getStoreForUnitType(activeUnitType) === 'battlemech' &&
    Boolean(getUnitStore(activeTabId));
  const canSave = Boolean(activeTabId) && !librarySaveDisabledReason;

  const createBlankUnit = (): void => {
    createNewUnit(BLANK_MECH);
    closeLoadDialog();
  };
  const configureNewUnit = (): void => {
    closeLoadDialog();
    openNewTabModal();
  };

  usePageMenuCommand('file:new', !isLoading, configureNewUnit);
  usePageMenuCommand('file:open', !isLoading, openLoadDialog);
  usePageMenuCommand('file:save', !isLoading && canSave, openSaveDialog);
  usePageMenuCommand('file:export', !isLoading && canExport, openExportDialog);
  usePageMenuCommand(
    'edit:duplicate-unit',
    !isLoading && Boolean(canDuplicate),
    duplicateActiveUnit,
  );

  if (isLoading) {
    return (
      <div className={`flex h-full items-center justify-center ${className}`}>
        <div className="text-text-theme-secondary">Loading...</div>
      </div>
    );
  }

  if (tabs.length === 0) {
    return (
      <MultiUnitTabsEmptyState
        className={className}
        onOpenNewTabModal={configureNewUnit}
        onCreateBlankUnit={createBlankUnit}
        onOpenLoadDialog={openLoadDialog}
        isNewTabModalOpen={isNewTabModalOpen}
        onCloseNewTabModal={closeNewTabModal}
        onCreateUnit={createNewUnit}
        isLoadDialogOpen={isLoadDialogOpen}
        isLoadingUnit={isLoadingUnit}
        unitLoadError={unitLoadError}
        onSelectionChange={cancelPendingLoad}
        onLoadUnit={handleLoadUnit}
        onCloseLoadDialog={closeLoadDialog}
      />
    );
  }

  return (
    <div className={`flex h-full flex-col ${className}`}>
      {/* The unit tab is the visible title; screen readers get a heading. */}
      <h1 className="sr-only">
        Customize {tabs.find((tab) => tab.id === activeTabId)?.name ?? 'Unit'}
      </h1>
      <CustomizerCommandBar>
        <TabBar
          className="min-w-0 flex-1"
          tabs={tabBarTabs}
          activeTabId={activeTabId}
          onSelectTab={selectTab}
          onCloseTab={closeTab}
          onRenameTab={renameTab}
          onDuplicate={canDuplicate ? duplicateActiveUnit : undefined}
          onLoadUnit={openLoadDialog}
          onExport={openExportDialog}
          onImport={openImportDialog}
          canExport={canExport}
          onOpenSavedHistory={openSavedHistory}
          savedHistoryDisabledReason={savedHistoryDisabledReason}
          actions={
            !librarySaveDisabledReason && (
              <UnitSaveAction
                unitId={activeTabId}
                unitType={activeUnitType}
                disabledReason={librarySaveDisabledReason}
                onSave={openSaveDialog}
              />
            )
          }
        />
      </CustomizerCommandBar>

      {/* Only editors with an edit history hold a place for it. */}
      {activeTabId &&
        editStatusHost &&
        createPortal(<UnitEditControls unitId={activeTabId} />, editStatusHost)}

      <UnitEditStatusSlotContext.Provider value={setEditStatusHost}>
        <DismissUnitLoadConfirmation.Provider value={dismissLoadConfirmation}>
          <div className="min-h-0 flex-1 overflow-hidden">{children}</div>
        </DismissUnitLoadConfirmation.Provider>
      </UnitEditStatusSlotContext.Provider>

      <NewTabModal
        isOpen={isNewTabModalOpen}
        onClose={closeNewTabModal}
        onCreateUnit={createNewUnit}
      />

      <UnsavedChangesDialog
        key={closeDialog.isOpen ? `close:${closeDialog.tabId}` : 'closed'}
        isOpen={closeDialog.isOpen}
        unitName={closeDialog.tabName}
        onClose={handleCloseDialogCancel}
        onDiscard={handleCloseDialogDiscard}
        onSave={handleCloseDialogSave}
      />

      <TargetedSaveUnitDialog
        isOpen={saveDialog.isOpen}
        isSaving={isSaving}
        initialChassis={saveDialog.chassis}
        initialVariant={saveDialog.variant}
        currentUnitId={saveDialog.tabId ?? undefined}
        onSave={handleSaveDialogSave}
        onCancel={handleSaveDialogCancel}
      />

      <SavedHistoryDialog
        isOpen={historyDialog.isOpen}
        tabId={historyDialog.tabId}
        libraryId={historyDialog.libraryId}
        unitName={historyDialog.unitName}
        currentVersion={historyDialog.currentVersion}
        onClose={closeHistoryDialog}
        onRestoreDraft={restoreHistoryVersion}
      />

      <UnitLoadDialog
        onCreateBlankUnit={createBlankUnit}
        onConfigureNewUnit={configureNewUnit}
        isOpen={isLoadDialogOpen}
        isLoadingUnit={isLoadingUnit}
        unitLoadError={unitLoadError}
        onSelectionChange={cancelPendingLoad}
        onLoadUnit={handleLoadUnit}
        onCancel={closeLoadDialog}
      />

      {exportSession && (
        <ExportDialog
          key={`export:${exportSession.tabId}:${exportSession.seq}`}
          isOpen
          onClose={closeExportDialog}
          onKeepOpenChange={setExportKeepOpen}
          contentType="unit"
          content={exportSession.data}
          onExportComplete={() => {
            showToast({
              message: 'Unit exported successfully',
              variant: 'success',
            });
          }}
          onExportCancelled={() => {
            showToast({
              message:
                'Export cancelled: you left the page before signing finished',
              variant: 'warning',
            });
          }}
        />
      )}

      <ImportDialog
        isOpen={isImportDialogOpen}
        onClose={closeImportDialog}
        handlers={unitImportHandlers}
        onImportComplete={handleImportComplete}
      />
    </div>
  );
}
