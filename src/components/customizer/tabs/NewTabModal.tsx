/** @spec openspec/specs/multi-unit-tabs/spec.md */
import React, { useId } from 'react';

import { AppIcon } from '@/components/ui/AppIcon';

import type { CreateUnit } from './NewTabModal.constants';

import { ModalOverlay } from '../dialogs/ModalOverlay';
import { UnitSetupForm } from './UnitSetupForm';

interface INewTabModalProps {
  isOpen: boolean;
  onClose: () => void;
  onCreateUnit: CreateUnit;
}

export function NewTabModal({
  isOpen,
  onClose,
  onCreateUnit,
}: INewTabModalProps): React.ReactElement | null {
  const title = useId();
  if (!isOpen) return null;
  return (
    <ModalOverlay
      isOpen
      onClose={onClose}
      ariaLabelledBy={title}
      fullScreenOnMobile
      className="flex max-w-xl flex-col"
    >
      <div className="border-border-theme-subtle flex shrink-0 items-center justify-between border-b px-4 py-2 sm:px-6">
        <h2
          id={title}
          className="text-text-theme-primary text-lg font-semibold"
        >
          Create New Unit
        </h2>
        <button
          type="button"
          aria-label="Close unit setup"
          onClick={onClose}
          className="text-text-theme-secondary hover:bg-surface-raised flex min-h-11 min-w-11 items-center justify-center rounded-md"
        >
          <AppIcon name="close" size="control" aria-hidden="true" />
        </button>
      </div>
      <UnitSetupForm onCreateUnit={onCreateUnit} onClose={onClose} />
    </ModalOverlay>
  );
}
