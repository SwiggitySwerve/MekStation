import React from 'react';

import { AppIcon } from '@/components/ui/AppIcon';

import { customizerStyles as cs } from '../styles';

export function DialogCloseButton({
  onClose,
}: {
  onClose: () => void;
}): React.ReactElement {
  return (
    <button
      onClick={onClose}
      className={cs.dialog.closeBtn}
      aria-label="Close dialog"
    >
      <AppIcon name="close" />
    </button>
  );
}
