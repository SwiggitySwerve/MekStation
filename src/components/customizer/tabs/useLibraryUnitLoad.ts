/** @spec openspec/specs/multi-unit-tabs/spec.md */
import { useCallback, useEffect, useRef, useState } from 'react';

import type { LoadUnitSource } from '@/components/customizer/dialogs/UnitLoadDialog';
import type { IUnitIndexEntry } from '@/services/common/types';

import { getCanonicalUnitService } from '@/services/units/CanonicalUnitService';
import { LoadRequestCoordinator } from '@/services/units/unitLoaderService/LoadRequestCoordinator';

import { useUnitLoadFeedback } from '../shared/useUnitLoadFeedback';
import { loadUnitIntoTab } from './useMultiUnitTabsController.helpers';

export interface ILibraryUnitLoad {
  isLoadDialogOpen: boolean;
  isLoadingUnit: boolean;
  unitLoadError: string | null;
  cancelPendingLoad: () => void;
  dismissLoadConfirmation: () => void;
  openLoadDialog: () => void;
  closeLoadDialog: () => void;
  handleLoadUnit: (
    unit: IUnitIndexEntry,
    source: LoadUnitSource,
  ) => Promise<void>;
}

type LoadTarget = Pick<
  Parameters<typeof loadUnitIntoTab>[0],
  'createTab' | 'navigateToTab'
>;

/** The dialog and Quick Start share one cancellable request per tab controller. */
export function useLibraryUnitLoad({
  createTab,
  navigateToTab,
}: LoadTarget): ILibraryUnitLoad {
  const [isLoadDialogOpen, setIsLoadDialogOpen] = useState(false);
  const [isLoadingUnit, setIsLoadingUnit] = useState(false);
  const {
    unitLoadError,
    clearUnitLoadError,
    dismissLoadConfirmation,
    showLoadFeedback,
  } = useUnitLoadFeedback(isLoadDialogOpen);
  const loadRequests = useRef(new LoadRequestCoordinator());
  const cancelPendingLoad = useCallback(() => {
    loadRequests.current.cancel();
    clearUnitLoadError();
    setIsLoadingUnit(false);
  }, [clearUnitLoadError]);
  useEffect(() => {
    const requests = loadRequests.current;
    return () => requests.cancel();
  }, []);

  const openLoadDialog = useCallback(() => {
    setIsLoadDialogOpen(true);
  }, []);

  const closeLoadDialog = useCallback(() => {
    cancelPendingLoad();
    setIsLoadDialogOpen(false);
  }, [cancelPendingLoad]);

  const handleLoadUnit = useCallback(
    async (unit: IUnitIndexEntry, source: LoadUnitSource) => {
      const requests = loadRequests.current;
      const ticket = requests.begin(
        JSON.stringify([source, unit.family ?? 'battlemechs', unit.id]),
        source === 'canonical'
          ? () => getCanonicalUnitService().invalidateUnit(unit.id, unit.family)
          : undefined,
      );
      if (!ticket) return;
      clearUnitLoadError();
      try {
        await loadUnitIntoTab({
          unit,
          source,
          createTab,
          navigateToTab,
          setIsLoadDialogOpen,
          setIsLoadingUnit,
          showToast: showLoadFeedback,
          isCurrent: () => requests.isCurrent(ticket),
        });
      } finally {
        requests.finish(ticket);
      }
    },
    [createTab, navigateToTab, clearUnitLoadError, showLoadFeedback],
  );

  return {
    isLoadDialogOpen,
    isLoadingUnit,
    unitLoadError,
    openLoadDialog,
    closeLoadDialog,
    cancelPendingLoad,
    dismissLoadConfirmation,
    handleLoadUnit,
  };
}
