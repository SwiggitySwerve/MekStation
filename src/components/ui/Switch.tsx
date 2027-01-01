import React, { useId } from 'react';

/** A setting that takes effect at once. In a form, use a Checkbox. */
export function Switch({
  label,
  description,
  checked,
  onChange,
  disabled = false,
  'data-testid': testId,
}: {
  label: string;
  description?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  'data-testid'?: string;
}): React.ReactElement {
  const id = useId();
  const descriptionId = `${id}-description`;
  return (
    <div
      className={`flex items-center justify-between gap-4 ${disabled ? 'opacity-60' : ''}`}
    >
      <div className="min-w-0 flex-1">
        <label
          htmlFor={id}
          className="text-text-theme-primary block text-sm font-normal"
        >
          {label}
        </label>
        {description && (
          <div
            id={descriptionId}
            className="text-text-theme-secondary mt-0.5 text-xs"
          >
            {description}
          </div>
        )}
      </div>
      <button
        id={id}
        type="button"
        role="switch"
        aria-describedby={description ? descriptionId : undefined}
        aria-checked={checked}
        disabled={disabled}
        data-testid={testId}
        onClick={() => onChange(!checked)}
        className={`focus:ring-accent focus:ring-offset-surface-base rounded-control relative h-7 w-12 flex-shrink-0 cursor-pointer border-2 transition-colors duration-200 ease-in-out before:absolute before:inset-x-0 before:-inset-y-2.5 focus:ring-2 focus:ring-offset-2 focus:outline-none disabled:cursor-not-allowed pointer-fine:before:hidden ${
          checked
            ? 'bg-accent border-accent-hover'
            : 'bg-surface-raised border-edge-press enabled:hover:bg-surface-raised/80 enabled:hover:border-border-theme-strong'
        } `}
      >
        <span
          aria-hidden="true"
          className={`rounded-tag absolute top-0.5 left-0.5 h-5 w-5 shadow-md transition-transform duration-200 ease-in-out ${checked ? 'bg-on-accent translate-x-5' : 'translate-x-0 bg-white'} `}
        />
      </button>
    </div>
  );
}
