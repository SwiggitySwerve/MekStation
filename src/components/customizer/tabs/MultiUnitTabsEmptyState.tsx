import React from 'react';

import {
  UnitLoadDialog,
  LoadUnitSource,
} from '@/components/customizer/dialogs/UnitLoadDialog';
import { AppIcon } from '@/components/ui/AppIcon';
import { IUnitIndexEntry } from '@/services/common/types';

import type { CreateUnit } from './NewTabModal.constants';

import { NewTabModal } from './NewTabModal';
import { QuickStartUnits } from './QuickStartUnits';
import { UnitSetupForm } from './UnitSetupForm';

interface MultiUnitTabsEmptyStateProps {
  className: string;
  onOpenNewTabModal: () => void;
  onCreateBlankUnit: () => void;
  onOpenLoadDialog: () => void;
  isNewTabModalOpen: boolean;
  onCloseNewTabModal: () => void;
  onCreateUnit: CreateUnit;
  isLoadDialogOpen: boolean;
  isLoadingUnit: boolean;
  unitLoadError: string | null;
  onSelectionChange: () => void;
  onLoadUnit: (unit: IUnitIndexEntry, source: LoadUnitSource) => Promise<void>;
  onCloseLoadDialog: () => void;
}

export function MultiUnitTabsEmptyState({
  className,
  onOpenNewTabModal,
  onCreateBlankUnit,
  onOpenLoadDialog,
  isNewTabModalOpen,
  onCloseNewTabModal,
  onCreateUnit,
  isLoadDialogOpen,
  isLoadingUnit,
  unitLoadError,
  onSelectionChange,
  onLoadUnit,
  onCloseLoadDialog,
}: MultiUnitTabsEmptyStateProps): React.ReactElement {
  return (
    <div
      className={`flex h-full min-h-0 scroll-pb-36 flex-col overflow-auto px-4 pt-5 sm:px-6 sm:pt-9 ${className}`}
    >
      <div className="mx-auto my-auto grid w-full max-w-5xl grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 gap-y-4 pb-5 sm:gap-y-5 sm:pb-9 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)] lg:grid-rows-[auto_auto_auto_1fr] lg:items-start lg:gap-x-10">
        <h1 className="text-text-theme-primary flex items-center gap-2 text-xl font-semibold max-[340px]:text-base sm:text-3xl lg:col-span-2">
          <AppIcon
            name="mech"
            size="control"
            className="text-accent max-[380px]:hidden"
            aria-hidden="true"
          />
          Build a Unit
        </h1>
        <button
          type="button"
          onClick={onOpenLoadDialog}
          className="border-border-theme-strong hover:bg-surface-base text-text-theme-primary focus-visible:outline-text-theme-primary flex min-h-11 items-center justify-center gap-2 rounded-md border bg-transparent px-3 text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-2 max-[340px]:!px-2 lg:col-start-2 lg:row-start-3 lg:w-full"
        >
          <AppIcon name="list" size="control" aria-hidden="true" />
          Load from Library
        </button>

        <section className="bg-surface-base border-border-theme col-span-2 min-w-0 rounded-xl border p-4 sm:p-6 lg:col-span-1 lg:col-start-1 lg:row-span-3 lg:row-start-2">
          <h2 className="text-text-theme-primary mb-4 text-lg font-semibold">
            Start from Scratch
          </h2>
          <UnitSetupForm onCreateUnit={onCreateUnit} disabled={isLoadingUnit} />
        </section>

        <div className="col-span-2 min-w-0 lg:col-span-1 lg:col-start-2 lg:row-start-2 lg:pt-6">
          <h2 className="text-text-theme-primary text-lg font-semibold">
            Start from a Design
          </h2>
          <p className="text-text-theme-secondary mt-1 text-sm leading-relaxed">
            Open a classic or a saved unit in its own tab. Your edits stay in a
            draft until you save.
          </p>
        </div>
        <div className="col-span-2 min-w-0 lg:col-span-1 lg:col-start-2 lg:row-start-4">
          <QuickStartUnits
            isLoadingUnit={isLoadingUnit}
            onLoadUnit={onLoadUnit}
          />
        </div>
      </div>

      <NewTabModal
        isOpen={isNewTabModalOpen}
        onClose={onCloseNewTabModal}
        onCreateUnit={onCreateUnit}
      />

      <UnitLoadDialog
        onCreateBlankUnit={onCreateBlankUnit}
        onConfigureNewUnit={onOpenNewTabModal}
        isOpen={isLoadDialogOpen}
        isLoadingUnit={isLoadingUnit}
        unitLoadError={unitLoadError}
        onSelectionChange={onSelectionChange}
        onLoadUnit={onLoadUnit}
        onCancel={onCloseLoadDialog}
      />
    </div>
  );
}
