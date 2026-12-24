import React, { useId } from 'react';

import { IconButton } from '@/components/ui/IconButton';
import { ModalOverlay } from '@/components/ui/ModalOverlay';

import type { CreateUnit } from './NewTabModal.constants';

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
        <IconButton icon="close" label="Close unit setup" onClick={onClose} />
      </div>
      <UnitSetupForm onCreateUnit={onCreateUnit} onClose={onClose} />
    </ModalOverlay>
  );
}
