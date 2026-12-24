import React, { useId } from 'react';

interface CheckboxProps extends Omit<
  React.ComponentPropsWithRef<'input'>,
  'type' | 'onChange'
> {
  label: React.ReactNode;
  description?: React.ReactNode;
  onChange: (checked: boolean) => void;
}

/** A choice that is part of a form or a list. The whole line is the target. */
export function Checkbox({
  label,
  description,
  onChange,
  className = '',
  ...props
}: CheckboxProps): React.ReactElement {
  const descriptionId = useId();
  return (
    <div className={`text-sm ${className}`}>
      <label className="text-text-theme-primary flex min-h-6 cursor-pointer items-center gap-2 has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-60 pointer-coarse:min-h-11">
        <input
          aria-describedby={description ? descriptionId : undefined}
          {...props}
          type="checkbox"
          onChange={(event) => onChange(event.target.checked)}
          className="shrink-0"
        />
        {label}
      </label>
      {description && (
        <p
          id={descriptionId}
          className="text-text-theme-secondary pl-6 text-xs"
        >
          {description}
        </p>
      )}
    </div>
  );
}
