/**
 * Keep the decision beside the order. Opening it only moves focus to Cancel.
 * The caller still owns authority, availability and single submission.
 */
import React, { useEffect, useId, useRef } from 'react';

import { BattleAction, BattleSection } from './BattleWindow';

interface IInlineOrderConfirmationProps {
  readonly id?: string;
  readonly title: string;
  readonly children?: React.ReactNode;
  readonly confirmLabel: string;
  /** Nothing is lost by the order, so its button does not warn. */
  readonly harmless?: boolean;
  readonly dangerConfirm?: boolean;
  readonly disabled?: boolean;
  /** The order is being carried out: neither answer can be given. */
  readonly busy?: boolean;
  /** While asked, the menu shows nothing but this question. */
  readonly takesOver?: boolean;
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
  dangerConfirm,
  disabled,
  busy,
  takesOver,
  testId,
  onConfirm,
  onCancel,
  onDismiss,
}: IInlineOrderConfirmationProps): React.ReactElement {
  const heading = useId();
  const fallback = useId();
  const description = id ? id + '-description' : fallback;
  const cancel = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    cancel.current?.focus({ preventScroll: true });
    cancel.current
      ?.closest('[data-order-confirmation]')
      ?.scrollIntoView?.({ block: 'nearest' });
  }, []);

  return (
    <BattleSection
      id={id}
      role="group"
      data-order-confirmation
      data-takes-over={takesOver || undefined}
      aria-labelledby={heading}
      aria-describedby={children ? description : undefined}
      className="flex w-full min-w-0 flex-wrap items-center gap-1 px-2 text-sm"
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
      <div
        className={takesOver ? 'basis-full' : undefined}
        data-testid={testId && testId + '-confirm-text'}
      >
        <strong id={heading}>{title}</strong>{' '}
        {children && (
          <div className="mt-1" id={description}>
            {children}
          </div>
        )}
      </div>
      <div className="ml-auto flex gap-1">
        <BattleAction
          data-match-action
          ref={cancel}
          icon="close"
          label="Cancel"
          disabled={busy}
          data-testid={testId && testId + '-cancel'}
          onClick={onCancel}
        />
        <BattleAction
          data-match-action
          disabled={disabled || busy}
          icon="check"
          label={confirmLabel}
          data-danger-confirm={dangerConfirm || undefined}
          data-testid={testId && testId + '-confirm'}
          tone={harmless && !dangerConfirm ? 'primary' : 'danger'}
          onClick={onConfirm}
        />
      </div>
    </BattleSection>
  );
}
