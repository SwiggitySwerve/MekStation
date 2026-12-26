import { useCallback, useRef, useState } from 'react';

import { useToast } from '@/components/shared/Toast';
import { logger } from '@/utils/logger';

import { discardDraftOnClose } from '../shared/draftDiscard';
import { NO_LIBRARY_SAVE_TARGET_REASON } from './MultiUnitTabsUnitState';
import {
  type GetTabById,
  getLibrarySaveTarget,
  LIBRARY_SAVE_FAILED_MESSAGE,
  saveUnitToLibrary,
} from './unitLibrarySave';

export interface CloseDialogState {
  isOpen: boolean;
  tabId: string | null;
  tabName: string;
}

export interface SaveDialogState {
  isOpen: boolean;
  tabId: string | null;
  chassis: string;
  variant: string;
  closeAfterSave: boolean;
}

const INITIAL_CLOSE_DIALOG: CloseDialogState = {
  isOpen: false,
  tabId: null,
  tabName: '',
};

const INITIAL_SAVE_DIALOG: SaveDialogState = {
  isOpen: false,
  tabId: null,
  chassis: '',
  variant: '',
  closeAfterSave: false,
};

export function useDialogHandlers(
  performCloseTab: (tabId: string) => void,
  renameTab: (tabId: string, name: string) => void,
  getTabById: GetTabById,
): {
  closeDialog: CloseDialogState;
  saveDialog: SaveDialogState;
  isSaving: boolean;
  handleCloseDialogCancel: () => void;
  handleCloseDialogDiscard: () => void;
  handleCloseDialogSave: () => void;
  handleSaveDialogCancel: () => void;
  handleSaveDialogSave: (
    chassis: string,
    variant: string,
    overwriteId?: string,
  ) => Promise<void>;
  openCloseDialog: (tabId: string, tabName: string) => void;
  openSaveDialog: (tabId: string) => void;
} {
  const { showToast } = useToast();

  const [closeDialog, setCloseDialog] =
    useState<CloseDialogState>(INITIAL_CLOSE_DIALOG);
  const [saveDialog, setSaveDialog] =
    useState<SaveDialogState>(INITIAL_SAVE_DIALOG);
  const saveInFlight = useRef(false);
  const [isSaving, setIsSaving] = useState(false);

  const handleCloseDialogCancel = useCallback(() => {
    setCloseDialog(INITIAL_CLOSE_DIALOG);
  }, []);

  const handleCloseDialogDiscard = useCallback(() => {
    if (closeDialog.tabId) {
      const tab = getTabById(closeDialog.tabId);
      if (tab) {
        discardDraftOnClose(tab).catch((error: unknown) =>
          logger.warn('The closed browser draft was not deleted:', error),
        );
      }
      performCloseTab(closeDialog.tabId);
    }
    setCloseDialog(INITIAL_CLOSE_DIALOG);
  }, [closeDialog.tabId, getTabById, performCloseTab]);

  const openSaveDialogForTab = useCallback(
    (tabId: string, closeAfterSave: boolean) => {
      if (saveInFlight.current) return;
      const target = getLibrarySaveTarget(tabId, getTabById);
      if (target.kind === 'refused') {
        showToast({ message: target.reason, variant: 'error' });
        return;
      }

      setSaveDialog({
        isOpen: true,
        tabId,
        chassis: target.chassis,
        variant: target.variant,
        closeAfterSave,
      });

      if (closeAfterSave) {
        setCloseDialog(INITIAL_CLOSE_DIALOG);
      }
    },
    [getTabById, showToast],
  );

  const handleCloseDialogSave = useCallback(() => {
    if (closeDialog.tabId) {
      openSaveDialogForTab(closeDialog.tabId, true);
    }
  }, [closeDialog.tabId, openSaveDialogForTab]);

  const openSaveDialog = useCallback(
    (tabId: string) => {
      openSaveDialogForTab(tabId, false);
    },
    [openSaveDialogForTab],
  );

  const handleSaveDialogCancel = useCallback(() => {
    if (saveInFlight.current) return;
    setSaveDialog(INITIAL_SAVE_DIALOG);
  }, []);

  const handleSaveDialogSave = useCallback(
    async (chassis: string, variant: string, overwriteId?: string) => {
      // The disabled Saving... button says why a re-entry does nothing.
      if (saveInFlight.current) return;
      if (!saveDialog.isOpen || !saveDialog.tabId) {
        showToast({ message: NO_LIBRARY_SAVE_TARGET_REASON, variant: 'error' });
        return;
      }
      const targetId = saveDialog.tabId;
      // Refuse before taking the in-flight lock, so a refusal never blocks a retry.
      const target = getLibrarySaveTarget(targetId, getTabById);
      if (target.kind === 'refused') {
        showToast({ message: target.reason, variant: 'error' });
        return;
      }

      // React state alone cannot reject a second submission before rendering.
      saveInFlight.current = true;
      setIsSaving(true);
      try {
        const outcome = await saveUnitToLibrary({
          tabId: targetId,
          chassis,
          variant,
          overwriteId,
          getTab: getTabById,
          renameTab,
        });
        switch (outcome.kind) {
          case 'refused':
            showToast({ message: outcome.reason, variant: 'error' });
            return;
          case 'failed':
          case 'conflict':
            // The dialog stays open so a conflict can be saved under a new name.
            showToast({ message: outcome.message, variant: 'error' });
            return;
          case 'saved-with-warning':
            showToast({ message: outcome.message, variant: 'warning' });
            setSaveDialog(INITIAL_SAVE_DIALOG);
            return;
          case 'saved':
            showToast({
              message: `Unit "${outcome.unitName}" saved successfully!`,
              variant: 'success',
            });
            setSaveDialog(INITIAL_SAVE_DIALOG);
            // The toast or dialog update may edit or close the draft first.
            if (saveDialog.closeAfterSave && outcome.stillSaved()) {
              performCloseTab(targetId);
            }
            return;
          default: {
            const unhandled: never = outcome;
            throw new Error(
              `Unhandled library save outcome: ${String(unhandled)}`,
            );
          }
        }
      } catch (error) {
        const errorMessage =
          error instanceof Error ? error.message : 'Unknown save error';
        logger.error('Failed to save unit:', errorMessage);
        showToast({ message: LIBRARY_SAVE_FAILED_MESSAGE, variant: 'error' });
      } finally {
        saveInFlight.current = false;
        setIsSaving(false);
      }
    },
    [
      saveDialog.isOpen,
      saveDialog.tabId,
      saveDialog.closeAfterSave,
      getTabById,
      renameTab,
      performCloseTab,
      showToast,
    ],
  );

  const openCloseDialog = useCallback((tabId: string, tabName: string) => {
    setCloseDialog({
      isOpen: true,
      tabId,
      tabName,
    });
  }, []);

  return {
    closeDialog,
    saveDialog,
    isSaving,
    handleCloseDialogCancel,
    handleCloseDialogDiscard,
    handleCloseDialogSave,
    handleSaveDialogCancel,
    handleSaveDialogSave,
    openCloseDialog,
    openSaveDialog,
  };
}
