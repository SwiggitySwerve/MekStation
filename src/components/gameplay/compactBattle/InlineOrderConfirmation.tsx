/**
 * Keep the decision beside the order. Opening it only moves focus to Cancel.
 * The caller still owns authority, availability and single submission.
 */
import React, { useEffect, useId, useRef } from 'react';

import { Button } from '@/components/ui/Button';

interface IInlineOrderConfirmationProps {
  readonly id?: string;
  readonly title: string;
  readonly children?: React.ReactNode;
  readonly confirmLabel: string;
  /** Nothing is lost by the order, so its button does not warn. */
  readonly harmless?: boolean;
  readonly disabled?: boolean;
  readonly testId?: string;
  readonly onConfirm: () => void;
  readonly onCancel: () => void;
  readonly onDismiss: () => void;
}

export function InlineOrderConfirmation({
  id,
  title,
  children,
  confirmLabel,
  harmless = false,
  disabled,
  testId,
  onConfirm,
  onCancel,
  onDismiss,
}: IInlineOrderConfirmationProps): React.ReactElement {
  const heading = useId();
  const description = useId();
  const cancel = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    cancel.current?.focus();
  }, []);

  return (
    <section
      id={id}
      role="group"
      data-order-confirmation
      aria-labelledby={heading}
      aria-describedby={children ? description : undefined}
      className="border-tactical-border bg-tactical-surface text-tactical-text-strong rounded-control flex w-full min-w-0 flex-col gap-2 border p-2 text-sm"
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || event.nativeEvent.isComposing) return;
        event.preventDefault();
        event.stopPropagation();
        onCancel();
      }}
      onBlur={(event) => {
        // A different control now has focus. Disarm without stealing it back.
        if (
          event.relatedTarget instanceof Node &&
          !event.currentTarget.contains(event.relatedTarget)
        )
          onDismiss();
      }}
    >
      <div data-testid={testId && testId + '-confirm-text'}>
        <strong id={heading}>{title}</strong>{' '}
        {children && (
          <div className="mt-1" id={description}>
            {children}
          </div>
        )}
      </div>
      <div className="flex flex-wrap justify-end gap-2">
        <Button
          data-match-action
          type="button"
          ref={cancel}
          data-testid={testId && testId + '-cancel'}
          variant="ghost"
          onClick={onCancel}
        >
          Cancel
        </Button>
        <Button
          data-match-action
          type="button"
          disabled={disabled}
          data-testid={testId && testId + '-confirm'}
          variant={harmless ? 'primary' : 'danger'}
          onClick={onConfirm}
        >
          {confirmLabel}
        </Button>
      </div>
    </section>
  );
}
