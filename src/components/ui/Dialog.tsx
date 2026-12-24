import React, { useId } from 'react';

import { IconButton } from './IconButton';
import { ModalOverlay } from './ModalOverlay';

export interface DialogProps {
  isOpen: boolean;
  /** Backdrop, Escape and the close button. */
  onClose: () => void;
  title: string;
  subtitle?: string;
  children: React.ReactNode;
  /** Action buttons, the main one last. */
  footer?: React.ReactNode;
  /** Use the native top layer, for a dialog above another dialog. */
  topLayer?: boolean;
  /** Width classes. */
  className?: string;
  /** Keep the dialog open while something runs. */
  preventClose?: boolean;
  hideCloseButton?: boolean;
  ariaLabelledBy?: string;
  ariaDescribedBy?: string;
  'data-testid'?: string;
}

/** A dialog with a title, a body and action buttons. */
export function Dialog({
  isOpen,
  onClose,
  title,
  subtitle,
  children,
  footer,
  topLayer = false,
  className = 'max-w-lg',
  preventClose = false,
  hideCloseButton = false,
  ariaLabelledBy,
  ariaDescribedBy,
  'data-testid': testId,
}: DialogProps): React.ReactElement | null {
  const id = useId();
  const titleId = ariaLabelledBy ?? `${id}-title`;
  const subtitleId = subtitle ? `${id}-subtitle` : undefined;

  return (
    <ModalOverlay
      topLayer={topLayer}
      isOpen={isOpen}
      onClose={onClose}
      preventClose={preventClose}
      // Only the body scrolls, so the title and the buttons stay in view.
      className={`flex flex-col ${className}`}
      ariaLabelledBy={titleId}
      ariaDescribedBy={ariaDescribedBy ?? subtitleId}
      data-testid={testId}
    >
      <div className="dialog-header shrink-0">
        <div>
          <h3 id={titleId} className="dialog-header-title">
            {title}
          </h3>
          {subtitle && (
            <p id={subtitleId} className="dialog-header-subtitle">
              {subtitle}
            </p>
          )}
        </div>
        {!hideCloseButton && (
          <IconButton
            icon="close"
            label="Close dialog"
            onClick={onClose}
            disabled={preventClose}
          />
        )}
      </div>
      <div className="dialog-content min-h-0 overflow-y-auto">{children}</div>
      {footer && <div className="dialog-footer shrink-0">{footer}</div>}
    </ModalOverlay>
  );
}
