/**
 * Keep the decision beside the order. Opening it only moves focus to Cancel.
 * The caller still owns authority, availability and single submission.
 * @spec openspec/changes/immersive-mobile-battle/specs/tactical-map-interface/spec.md
 */
import React, { useEffect, useId, useRef } from 'react';

interface IInlineOrderConfirmationProps {
  readonly id?: string;
  readonly title: string;
  readonly children?: React.ReactNode;
  readonly confirmLabel: string;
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
      className="border-tactical-border bg-tactical-surface text-tactical-text-strong flex w-full min-w-0 flex-col gap-2 rounded-lg border p-2 text-sm"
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
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          ref={cancel}
          data-testid={testId && testId + '-cancel'}
          className="border-tactical-border bg-tactical-surface-raised focus-visible:outline-tactical-primary min-h-11 flex-auto rounded-md border px-2 py-1 font-medium focus-visible:outline-2"
          onClick={onCancel}
        >
          Cancel
        </button>
        <button
          type="button"
          disabled={disabled}
          data-testid={testId && testId + '-confirm'}
          className="border-tactical-danger bg-tactical-danger/15 text-tactical-danger focus-visible:outline-tactical-primary min-h-11 flex-auto rounded-md border px-2 py-1 font-semibold focus-visible:outline-2 disabled:opacity-50"
          onClick={onConfirm}
        >
          {confirmLabel}
        </button>
      </div>
    </section>
  );
}
