import {
  useEffect,
  useId,
  useRef,
  type ReactElement,
  type ReactNode,
} from 'react';

const focusRing =
  'focus-visible:ring-text-theme-primary focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-offset-surface-deep focus-visible:outline-none';

export const actionButtonClass = `bg-surface-raised hover:bg-border-theme border-border-theme text-text-theme-secondary inline-flex min-h-[44px] items-center justify-center rounded-lg border px-4 text-sm font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-70 ${focusRing}`;

export const fieldClass =
  'bg-surface-base text-text-theme-primary border-border-theme aria-[invalid=true]:border-red-500 min-h-[44px] w-full rounded-lg border px-3 text-sm disabled:cursor-not-allowed disabled:opacity-70';

const confirmClass = `inline-flex min-h-[44px] items-center justify-center rounded-lg border border-transparent px-4 text-sm font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-70 ${focusRing}`;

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
      className="border-warning/60 bg-surface-raised mt-3 rounded-lg border p-3"
    >
      <p
        id={`${id}-title`}
        className="text-text-theme-primary text-sm font-semibold"
      >
        {title}
      </p>
      <div className="text-text-theme-secondary mt-1 text-sm">{children}</div>
      <div className="mt-3 flex flex-wrap gap-2">
        <button
          ref={cancelRef}
          type="button"
          onClick={onCancel}
          className={actionButtonClass}
        >
          {cancelLabel}
        </button>
        <button
          type="button"
          disabled={disabled}
          onClick={onConfirm}
          className={`${confirmClass} ${danger ? 'bg-red-600 text-white hover:bg-red-500' : 'bg-accent hover:bg-accent-hover text-on-accent'}`}
        >
          {confirmLabel}
        </button>
      </div>
    </div>
  );
}
