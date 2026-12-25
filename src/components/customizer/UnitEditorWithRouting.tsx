import React, { useCallback, useEffect, useMemo, useState } from 'react';

import type { IUnitValidationError } from '@/types/validation/UnitValidationInterfaces';

import { ErrorBoundary } from '@/components/common';
import { CampaignRefitCommandBar } from '@/components/customizer/campaign/CampaignRefitCommandBar';
import { ResponsiveLoadoutTray } from '@/components/customizer/equipment/ResponsiveLoadoutTray';
import { BrowserDraftStatus } from '@/components/customizer/shared/BrowserDraftStatus';
import { addStatusNotesToTabCounts } from '@/components/customizer/shared/buildStatusSummary';
import { TabIssueNotice } from '@/components/customizer/shared/TabIssueNotice';
import {
  getTabIssueNotice,
  getTabIssueTitles,
} from '@/components/customizer/shared/tabIssueTitles';
import { UnitEditStatusSlot } from '@/components/customizer/shared/UnitEditStatusSlot';
import { UnitInfoBanner } from '@/components/customizer/shared/UnitInfoBanner';
import {
  UnitSaveDetails,
  UnitSaveSummary,
} from '@/components/customizer/shared/UnitSaveSummary';
import { getStatusNotes } from '@/components/customizer/shared/unitStatStatus';
import { EditorLoadDiagnostics } from '@/components/customizer/shared/UnrecoveredCriticalSlotsNotice';
import { ValidationSummary } from '@/components/customizer/shared/ValidationSummary';
import { getEquipmentNeedingPlacement } from '@/components/customizer/tabs/CriticalSlotsTab.placement';
import {
  CustomizerTabs,
  DEFAULT_CUSTOMIZER_TABS,
} from '@/components/customizer/tabs/CustomizerTabs';
import { CustomizerTabId, VALID_TAB_IDS } from '@/hooks/useCustomizerRouter';
import { useDeviceType } from '@/hooks/useDeviceType';
import { useKeptSourceCells } from '@/hooks/useKeptSourceCells';
import { STORAGE_KEYS, usePersistedState } from '@/hooks/usePersistedState';
import { useValidationNavigation } from '@/hooks/useValidationNavigation';
import { useValidationToast } from '@/hooks/useValidationToast';
import { useUnitStore } from '@/stores/useUnitStore';
import { BREAKPOINTS } from '@/utils/responsive';
import { getTabForCategory } from '@/utils/validation/validationNavigation';

import { CustomizerToolbarContext } from './CustomizerToolbarContext';
import workbenchStyles from './CustomizerWorkbench.module.css';
import { CustomizerWorkspaceControls } from './CustomizerWorkspaceControls';
import {
  MiniatureToggle,
  MiniatureWorkspaceSplit,
  useMiniaturePanelOpen,
} from './miniature/MiniatureInspector';
import { RecordSheetPreviewValidationBanner } from './preview/RecordSheetPreviewValidationBanner';
import { MechBuildContext } from './shared/MechBuildContext';
import { customizerPanelId } from './tabs/customizerTabPanel';
import { useEditorBuildSummary } from './tabs/overview/useOverviewBuildSummary';
import { useUnitEditorLoadout } from './UnitEditorWithRoutingLoadout';
import { UnitEditorWithRoutingTabContent } from './UnitEditorWithRoutingTabContent';

/** Narrowest viewport whose application header also fits the Model toggle. */
const NARROW_HEADER_WIDTH = 360;

interface UnitEditorWithRoutingProps {
  activeTabId: CustomizerTabId;
  onTabChange: (tabId: CustomizerTabId) => void;
}

export function UnitEditorWithRouting({
  activeTabId,
  onTabChange,
}: UnitEditorWithRoutingProps): React.ReactElement {
  const [isTrayExpanded, setIsTrayExpanded] = usePersistedState(
    STORAGE_KEYS.LOADOUT_TRAY_EXPANDED,
    true,
  );

  const [isWideWorkspace, setIsWideWorkspace] = usePersistedState(
    'mekstation:customizer-wide-workspace',
    false,
  );

  const [isModelOpen, toggleModel] = useMiniaturePanelOpen();

  const unitId = useUnitStore((s) => s.id);
  const configuration = useUnitStore((s) => s.configuration);
  const armActuators = useUnitStore((s) => s.armActuators);
  const engineType = useUnitStore((s) => s.engineType);
  const engineRating = useUnitStore((s) => s.engineRating);
  const gyroType = useUnitStore((s) => s.gyroType);
  const cockpitType = useUnitStore((s) => s.cockpitType);
  const tonnage = useUnitStore((s) => s.tonnage);
  const equipment = useUnitStore((s) => s.equipment);
  const isOmni = useUnitStore((s) => s.isOmni);
  const removeEquipment = useUnitStore((s) => s.removeEquipment);
  const clearAllEquipment = useUnitStore((s) => s.clearAllEquipment);
  const clearEquipmentLocation = useUnitStore((s) => s.clearEquipmentLocation);
  const updateEquipmentLocation = useUnitStore(
    (s) => s.updateEquipmentLocation,
  );

  const { isMobile, viewportWidth } = useDeviceType();
  const phonePreview =
    activeTabId === 'preview' && isMobile && viewportWidth < BREAKPOINTS.sm;
  // The application header holds the unit tab and five 44 px controls; below
  // this width a sixth would squeeze the tab under its touch target, so the
  // Model toggle stays in the section bar there.
  const modelToggleInSectionBar =
    viewportWidth > 0 && viewportWidth < NARROW_HEADER_WIDTH;
  const modelToggle = (
    <MiniatureToggle open={isModelOpen} onToggle={toggleModel} />
  );
  const build = useEditorBuildSummary();
  const { stats: unitStats, mobileLoadoutStats, validation } = build;
  const validationNav = useValidationNavigation(validation);
  useValidationToast(validation, { onNavigate: onTabChange });

  const {
    selectedEquipmentId,
    loadoutEquipment,
    availableLocations,
    handleSelectEquipment,
    handleRemoveEquipment,
    handleRemoveAllEquipment,
    handleUnassignEquipment,
    handleQuickAssign,
    getAvailableLocationsForEquipment,
  } = useUnitEditorLoadout({
    keptCells: useKeptSourceCells(),
    isOmni,
    armActuators,
    tonnage,
    cockpitType,
    unitId,
    configuration,
    equipment,
    engineType,
    engineRating,
    gyroType,
    removeEquipment,
    clearAllEquipment,
    clearEquipmentLocation,
    updateEquipmentLocation,
  });

  const handleToggleTray = useCallback(() => {
    setIsTrayExpanded((prev) => !prev);
  }, [setIsTrayExpanded]);

  const handleTabChange = useCallback(
    (tabId: string) => {
      if (VALID_TAB_IDS.includes(tabId as CustomizerTabId)) {
        onTabChange(tabId as CustomizerTabId);
      }
    },
    [onTabChange],
  );

  const [toolbarTarget, setToolbarTarget] = useState<HTMLElement | null>(null);
  const [loadoutRequest, setLoadoutRequest] = useState(0);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [statusPanelRequest, setStatusPanelRequest] = useState(0);
  const [focusTarget, setFocusTarget] = useState<{
    unitId: string;
    tabId: CustomizerTabId;
    instanceId?: string;
    search?: true;
  } | null>(null);
  const requestLoadout = useCallback(() => {
    if (window.innerWidth < 768) setLoadoutRequest((value) => value + 1);
    else if (isWideWorkspace) setDrawerOpen(true);
    else setIsTrayExpanded(true);
  }, [isWideWorkspace, setIsTrayExpanded]);
  const toolbarLayout = useMemo(
    () => ({ target: toolbarTarget, requestLoadout }),
    [toolbarTarget, requestLoadout],
  );
  const browseEquipment = () => {
    setDrawerOpen(false);
    handleTabChange('equipment');
    setFocusTarget({ unitId, tabId: 'equipment', search: true });
  };
  const handleValidationIssue = useCallback(
    (issue: IUnitValidationError) => {
      const tabId = getTabForCategory(issue.category);
      const candidate = issue.field?.startsWith('criticalSlots.')
        ? issue.field.slice('criticalSlots.'.length)
        : undefined;
      const instanceId =
        candidate && equipment.some((item) => item.instanceId === candidate)
          ? candidate
          : undefined;
      if (instanceId) {
        handleSelectEquipment(instanceId);
        requestLoadout();
      }
      handleTabChange(tabId);
      setFocusTarget({ unitId, tabId, instanceId });
    },
    [equipment, handleSelectEquipment, handleTabChange, requestLoadout, unitId],
  );

  useEffect(() => {
    if (
      !focusTarget ||
      focusTarget.unitId !== unitId ||
      focusTarget.tabId !== activeTabId
    )
      return;
    let observer: MutationObserver | undefined;
    const focus = (): boolean => {
      const candidates = focusTarget.search
        ? Array.from(
            document.querySelectorAll<HTMLElement>('[data-equipment-search]'),
          )
        : focusTarget.instanceId
          ? Array.from(
              document.querySelectorAll<HTMLElement>(
                '[data-equipment-placement],[data-equipment-select]',
              ),
            ).filter(
              (element) =>
                element.dataset.equipmentPlacement === focusTarget.instanceId ||
                element.dataset.equipmentSelect === focusTarget.instanceId,
            )
          : [document.getElementById(customizerPanelId(activeTabId))];
      const target = candidates.find(
        (element) => element && element.getClientRects().length > 0,
      );
      if (!target) return false;
      target.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      target.focus({ preventScroll: true });
      setFocusTarget(null);
      return true;
    };
    if (!focus()) {
      observer = new MutationObserver(() => {
        if (focus()) observer?.disconnect();
      });
      observer.observe(document.body, { childList: true, subtree: true });
    }
    return () => observer?.disconnect();
  }, [activeTabId, unitId, focusTarget, selectedEquipmentId]);

  const { heatGenerated, heatDissipation, heatGeneration } = unitStats;
  const statusNotes = useMemo(
    () => getStatusNotes(heatGenerated, heatDissipation, heatGeneration),
    [heatGenerated, heatDissipation, heatGeneration],
  );
  const tabIssueCounts = useMemo(
    () => addStatusNotesToTabCounts(validationNav.errorsByTab, statusNotes),
    [validationNav.errorsByTab, statusNotes],
  );
  const tabIssueTitles = useMemo(
    () => getTabIssueTitles(validation.result, statusNotes),
    [validation.result, statusNotes],
  );
  // Overview lists every issue in its readiness rows and Preview is not an
  // editing surface, so the notice appears on the other tabs only.
  // Critical Slots shows its own "to place" banner for the same problem, so
  // the notice stays out of the way while that banner is visible.
  const placementBannerShowing =
    activeTabId === 'criticals' &&
    getEquipmentNeedingPlacement(
      equipment,
      configuration,
      engineType,
      engineRating,
      gyroType,
      armActuators,
      cockpitType,
      tonnage,
    ).length > 0;
  const tabIssueNotice =
    activeTabId === 'overview' ||
    activeTabId === 'preview' ||
    placementBannerShowing
      ? null
      : getTabIssueNotice(
          tabIssueCounts[activeTabId],
          tabIssueTitles[activeTabId],
        );
  const showAllIssues = useCallback(
    () => setStatusPanelRequest((value) => value + 1),
    [],
  );
  const validationProps = {
    validation,
    unitName: unitStats.name,
    notes: statusNotes,
    onIssueNavigate: handleValidationIssue,
    onNavigate: handleTabChange,
    openRequest: statusPanelRequest,
  };
  const mobileStatus = isMobile ? (
    <ValidationSummary
      key={unitId}
      {...validationProps}
      compact
      preview={phonePreview}
      details={<UnitSaveDetails unitId={unitId} />}
    />
  ) : undefined;

  return (
    <CustomizerToolbarContext.Provider value={toolbarLayout}>
      <div
        className={`${workbenchStyles.workbench} flex h-full min-h-0 min-w-0 flex-1 flex-col overflow-hidden`}
        data-testid="customizer-workbench"
        data-preview={activeTabId === 'preview' || undefined}
      >
        <CampaignRefitCommandBar
          onTabChange={handleTabChange}
          issues={validation.result}
        />
        {!phonePreview && (
          <div className="bg-surface-base border-border-theme shrink-0 border-b">
            <UnitInfoBanner stats={unitStats} compact status={mobileStatus} />
          </div>
        )}
        <div
          className={`${workbenchStyles.sectionBar} bg-surface-base border-border-theme flex h-[45px] shrink-0 items-center gap-1 border-b px-1 sm:pl-0`}
          data-testid="customizer-section-bar"
        >
          <CustomizerTabs
            tabs={DEFAULT_CUSTOMIZER_TABS}
            activeTab={activeTabId}
            onTabChange={handleTabChange}
            validationCounts={tabIssueCounts}
            issueTitles={tabIssueTitles}
            className="min-w-0 flex-1"
          />
          <div ref={setToolbarTarget} className="flex shrink-0 items-center" />
          {phonePreview && mobileStatus}
          {isMobile && (
            <div className="hidden max-w-64 min-w-0 shrink px-2 sm:block">
              <UnitSaveSummary unitId={unitId} />
            </div>
          )}
          <UnitEditStatusSlot
            className={`${workbenchStyles.editStatusSlot} border-border-theme shrink-0 md:border-l md:pl-2`}
          />
          {!isMobile && (
            <div className={workbenchStyles.statusControl}>
              <ValidationSummary key={unitId} {...validationProps} />
            </div>
          )}
          {modelToggleInSectionBar && modelToggle}
          <CustomizerWorkspaceControls
            leading={modelToggleInSectionBar ? undefined : modelToggle}
            wide={isWideWorkspace}
            onOpenLoadout={requestLoadout}
            onToggle={() => {
              setIsWideWorkspace((value) => !value);
              setDrawerOpen(false);
            }}
          />
        </div>
        {isMobile && (
          <BrowserDraftStatus
            unitId={unitId}
            compact
            onlyWhenFailed
            className="shrink-0 border-b border-red-400/40 bg-red-500/10 px-3 text-xs sm:hidden"
          />
        )}
        <div
          className={`${workbenchStyles.workspaceBody} flex min-h-0 flex-1 overflow-hidden pb-14 md:pb-0`}
        >
          <div className="flex min-h-0 min-w-0 flex-1 flex-col">
            <EditorLoadDiagnostics />
            {activeTabId === 'preview' && !phonePreview && (
              <RecordSheetPreviewValidationBanner
                validation={validation}
                notes={statusNotes}
                onReview={showAllIssues}
              />
            )}
            {tabIssueNotice && (
              <TabIssueNotice
                notice={tabIssueNotice}
                onShowAll={showAllIssues}
                statusRowIssue={
                  validation.errorCount === 0 &&
                  validation.warningCount === 0 &&
                  statusNotes.length === 1
                    ? statusNotes[0].label
                    : undefined
                }
              />
            )}
            <MiniatureWorkspaceSplit
              open={isModelOpen}
              selectedEquipmentId={selectedEquipmentId}
            >
              <div
                className={`${workbenchStyles.workspaceScroll} min-h-0 min-w-0 flex-1 overflow-auto`}
                data-testid="customizer-workspace"
              >
                <MechBuildContext.Provider value={build}>
                  <UnitEditorWithRoutingTabContent
                    activeTabId={activeTabId}
                    selectedEquipmentId={selectedEquipmentId}
                    onSelectEquipment={handleSelectEquipment}
                    onNavigate={handleTabChange}
                  />
                </MechBuildContext.Provider>
              </div>
            </MiniatureWorkspaceSplit>
          </div>
          <ErrorBoundary componentName="ResponsiveLoadoutTray">
            <ResponsiveLoadoutTray
              onBrowseEquipment={
                !loadoutEquipment.length && activeTabId !== 'equipment'
                  ? browseEquipment
                  : undefined
              }
              hideDesktopSidebar={isWideWorkspace}
              drawerOpen={drawerOpen}
              onCloseDrawer={() => setDrawerOpen(false)}
              openRequest={loadoutRequest}
              equipment={loadoutEquipment}
              equipmentCount={equipment.length}
              onRemoveEquipment={handleRemoveEquipment}
              onRemoveAllEquipment={handleRemoveAllEquipment}
              isExpanded={isTrayExpanded}
              onToggleExpand={handleToggleTray}
              selectedEquipmentId={selectedEquipmentId}
              onSelectEquipment={handleSelectEquipment}
              onUnassignEquipment={handleUnassignEquipment}
              onQuickAssign={handleQuickAssign}
              availableLocations={availableLocations}
              getAvailableLocationsForEquipment={
                getAvailableLocationsForEquipment
              }
              isOmni={isOmni}
              mobileStats={mobileLoadoutStats}
            />
          </ErrorBoundary>
        </div>
      </div>
    </CustomizerToolbarContext.Provider>
  );
}
