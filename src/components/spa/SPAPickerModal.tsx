/** The ability picker in a dialog that closes after a choice. */

import React from 'react';

import type { ISPADesignation } from '@/types/pilot/SPADesignation';
import type { ISPADefinition } from '@/types/spa/SPADefinition';

import { IconButton } from '@/components/ui';
import { ModalOverlay } from '@/components/ui/ModalOverlay';

import type { SPAPickerMode } from './SPAPicker/types';

import { SPAPicker } from './SPAPicker';

export interface SPAPickerModalProps {
  /** Open / closed state — controlled by the parent. */
  isOpen: boolean;
  /** Called when the modal is dismissed (close button, Escape, backdrop). */
  onClose: () => void;
  /** Fires after the user picks an SPA. Wrapper closes the modal first
   *  so consumers don't have to remember to call `onClose` themselves. */
  onSelect: (spa: ISPADefinition, designation?: ISPADesignation) => void;
  /** Pilot's currently-owned SPA ids — disable rows in the picker. */
  excludedIds?: readonly string[];
  /** Pilot's available XP — controls affordability filtering. */
  availableXP?: number;
  /** Picker mode: `purchase` hides flaws and origin-only abilities. */
  mode?: SPAPickerMode;
  /** Optional title override. Defaults to "Add Special Ability". */
  title?: string;
}

/**
 * Modal-hosted picker. Selection emits to the parent and closes the
 * modal in one step.
 */
export function SPAPickerModal({
  isOpen,
  onClose,
  onSelect,
  excludedIds,
  availableXP,
  mode = 'purchase',
  title = 'Add Special Ability',
}: SPAPickerModalProps): React.ReactElement | null {
  const handleSelect = (
    spa: ISPADefinition,
    designation?: ISPADesignation,
  ): void => {
    // Emit first so the parent can stage the purchase before the modal
    // tears down — keeps any error toast visible against the panel.
    onSelect(spa, designation);
    onClose();
  };

  return (
    <ModalOverlay
      isOpen={isOpen}
      onClose={onClose}
      className="max-h-[85vh] w-[760px] overflow-hidden"
    >
      {/* Bounded so that the list stays above the phone bar. */}
      <div className="flex max-h-[85vh] flex-col max-md:max-h-[calc(100vh-10rem)]">
        {/* Header — standard close-button pattern used across modals. */}
        <div className="border-border-theme-subtle bg-surface-deep/50 flex flex-shrink-0 items-center justify-between border-b px-6 py-4">
          <div>
            <h2 className="text-text-theme-primary text-lg font-bold">
              {title}
            </h2>
            <p className="text-text-theme-secondary text-sm">
              {availableXP !== undefined
                ? `${availableXP} XP available — pick an ability to add`
                : 'Browse the unified SPA catalog'}
            </p>
          </div>
          <IconButton icon="close" label="Close" onClick={onClose} />
        </div>

        {/* Picker body — keep the modal scrollable but avoid double-scrolling. */}
        <div className="flex-1 overflow-y-auto px-6 py-4">
          <SPAPicker
            onSelect={handleSelect}
            onCancel={onClose}
            excludedIds={excludedIds}
            availableXP={availableXP}
            mode={mode}
          />
        </div>
      </div>
    </ModalOverlay>
  );
}
