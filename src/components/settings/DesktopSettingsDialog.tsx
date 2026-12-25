/**
 * Desktop Settings Dialog
 *
 * Modal dialog for managing desktop application settings.
 * Organized into tabs: General, Data, Updates, Advanced.
 */

import React from 'react';

import {
  Button,
  Dialog,
  LoadingState,
  Notice,
  TabPanel,
  Tabs,
  type TabItem,
} from '@/components/ui';

import type {
  DesktopSettingsDialogProps,
  DesktopSettingsDialogState,
  SettingsTab,
} from './DesktopSettingsDialog.state';
import type { TabContentProps } from './DesktopSettingsDialog.tabs';

import { useDesktopSettingsDialogState } from './DesktopSettingsDialog.state';
import {
  AdvancedTab,
  DataTab,
  GeneralTab,
  UpdatesTab,
} from './DesktopSettingsDialog.tabs';

const TABS: readonly TabItem<SettingsTab>[] = [
  { id: 'general', label: 'General' },
  { id: 'data', label: 'Data' },
  { id: 'updates', label: 'Updates' },
  { id: 'advanced', label: 'Advanced' },
];

/**
 * Desktop Settings Dialog Component
 */
export function DesktopSettingsDialog({
  isOpen,
  onClose,
}: DesktopSettingsDialogProps): React.ReactElement | null {
  const dialog = useDesktopSettingsDialogState({ isOpen, onClose });

  if (!dialog.isElectron || !dialog.localSettings) {
    return null;
  }

  return <DesktopSettingsDialogShell dialog={dialog} />;
}

function DesktopSettingsDialogShell({
  dialog,
}: {
  readonly dialog: DesktopSettingsDialogState;
}): React.ReactElement {
  const tabContentProps: TabContentProps = {
    localSettings: dialog.localSettings!,
    updateLocalSetting: dialog.updateLocalSetting,
    handleReset: dialog.handleReset,
    api: dialog.api,
  };

  return (
    <>
      <Dialog
        isOpen={dialog.isOpen}
        onClose={dialog.handleClose}
        preventClose={dialog.isSaving}
        title="Preferences"
        ariaLabelledBy="desktop-settings-title"
        className="max-w-[600px]"
        footer={
          <DesktopSettingsFooter
            nothingToSave={dialog.activeTab === 'data' && !dialog.hasChanges}
            hasChanges={dialog.hasChanges}
            isSaving={dialog.isSaving}
            onApply={dialog.handleApply}
            onClose={dialog.handleClose}
            onSave={dialog.handleSave}
          />
        }
      >
        <Tabs
          idBase="desktop-settings"
          label="Preferences Sections"
          tabs={TABS}
          active={dialog.activeTab}
          onChange={dialog.setActiveTab}
        />
        <fieldset
          disabled={dialog.isSaving}
          className="max-h-[55vh] min-w-0 overflow-y-auto border-0 p-1"
        >
          <TabPanel idBase="desktop-settings" active={dialog.activeTab}>
            <DesktopSettingsTabContent
              activeTab={dialog.activeTab}
              isLoading={dialog.isLoading}
              tabContentProps={tabContentProps}
            />
          </TabPanel>
        </fieldset>
        {dialog.status && (
          <Notice
            tone={
              dialog.status.error
                ? 'error'
                : dialog.isSaving
                  ? 'info'
                  : 'success'
            }
          >
            {dialog.status.message}
          </Notice>
        )}
      </Dialog>
      <Dialog
        topLayer
        isOpen={dialog.isOpen && dialog.decision !== null}
        onClose={dialog.dismissDecision}
        preventClose={dialog.isSaving}
        title={
          dialog.decision?.action === 'reset'
            ? 'Reset desktop settings?'
            : 'Discard unsaved changes?'
        }
        footer={
          <>
            <Button
              variant="secondary"
              onClick={dialog.dismissDecision}
              disabled={dialog.isSaving}
            >
              {dialog.decision?.action === 'reset' ? 'Cancel' : 'Keep editing'}
            </Button>
            <Button
              variant="danger-confirm"
              onClick={dialog.approveDecision}
              disabled={dialog.isSaving}
            >
              {dialog.decision?.action === 'reset'
                ? 'Reset settings'
                : 'Discard changes'}
            </Button>
          </>
        }
      >
        {dialog.decision?.action === 'reset'
          ? 'Restore all desktop settings to their defaults?'
          : 'Your unsaved settings changes will be lost.'}
      </Dialog>
    </>
  );
}

function DesktopSettingsTabContent({
  activeTab,
  isLoading,
  tabContentProps,
}: {
  readonly activeTab: SettingsTab;
  readonly isLoading: boolean;
  readonly tabContentProps: TabContentProps;
}): React.ReactElement {
  if (isLoading) {
    return <LoadingState message="Loading settings..." />;
  }

  switch (activeTab) {
    case 'general':
      return <GeneralTab {...tabContentProps} />;
    case 'data':
      return <DataTab {...tabContentProps} />;
    case 'updates':
      return <UpdatesTab {...tabContentProps} />;
    case 'advanced':
      return <AdvancedTab {...tabContentProps} />;
  }
}

function DesktopSettingsFooter({
  nothingToSave,
  hasChanges,
  isSaving,
  onApply,
  onClose,
  onSave,
}: {
  /** The Data tab has no settings; changes made on another tab still count. */
  readonly nothingToSave: boolean;
  readonly hasChanges: boolean;
  readonly isSaving: boolean;
  readonly onApply: () => void;
  readonly onClose: () => void;
  readonly onSave: () => void;
}): React.ReactElement {
  if (nothingToSave) {
    return (
      <Button variant="secondary" onClick={onClose} disabled={isSaving}>
        Close
      </Button>
    );
  }
  return (
    <>
      {hasChanges && (
        <span className="text-accent mr-auto text-xs">Unsaved changes</span>
      )}
      <Button variant="secondary" onClick={onClose} disabled={isSaving}>
        Cancel
      </Button>
      <Button
        variant="secondary"
        onClick={onApply}
        disabled={isSaving || !hasChanges}
      >
        Apply
      </Button>
      <Button
        variant="primary"
        onClick={onSave}
        disabled={isSaving || !hasChanges}
        isLoading={isSaving}
      >
        {isSaving ? 'Saving...' : 'Save'}
      </Button>
    </>
  );
}
