import {
  useEffect,
  useId,
  useRef,
  type ReactElement,
  type ReactNode,
} from 'react';

import { Button } from '@/components/ui';

export interface IConfirmStripProps {
  readonly title: string;
  readonly confirmLabel: string;
  readonly cancelLabel?: string;
  readonly danger?: boolean;
  readonly disabled?: boolean;
  readonly onConfirm: () => void;
  readonly onCancel: () => void;
  readonly children?: ReactNode;
}

/**
 * Inline confirmation. It is not a form, so it can sit inside the parent's
 * campaign form. Focus starts on the safe choice; Escape cancels.
 */
export function ConfirmStrip({
  title,
  confirmLabel,
  cancelLabel = 'Cancel',
  danger = false,
  disabled = false,
  onConfirm,
  onCancel,
  children,
}: IConfirmStripProps): ReactElement {
  const id = useId();
  const cancelRef = useRef<HTMLButtonElement>(null);
  useEffect(() => cancelRef.current?.focus(), []);

  return (
    <div
      role="group"
      aria-labelledby={`${id}-title`}
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return;
        event.preventDefault();
        event.stopPropagation();
        onCancel();
      }}
      className="border-warning/60 bg-surface-raised rounded-control mt-3 border p-3"
    >
      <p
        id={`${id}-title`}
        className="text-text-theme-primary text-sm font-semibold"
      >
        {title}
      </p>
      <div className="text-text-theme-secondary mt-1 text-sm">{children}</div>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button
          ref={cancelRef}
          type="button"
          variant="ghost"
          onClick={onCancel}
        >
          {cancelLabel}
        </Button>
        <Button
          type="button"
          variant={danger ? 'danger' : 'primary'}
          disabled={disabled}
          onClick={onConfirm}
        >
          {confirmLabel}
        </Button>
      </div>
    </div>
  );
}
