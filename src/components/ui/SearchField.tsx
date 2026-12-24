import React from 'react';

import { AppIcon } from './AppIcon';
import { IconButton } from './IconButton';
import { Input } from './Input';

interface SearchFieldProps extends Omit<
  React.ComponentProps<typeof Input>,
  'type' | 'value' | 'onChange' | 'label' | 'description' | 'error'
> {
  /** What is searched, for example "Search units"; read out, not drawn. */
  label: string;
  value: string;
  onChange: (value: string) => void;
}

/** A search box: magnifier in front, a clear button once there is text. */
export function SearchField({
  label,
  value,
  onChange,
  placeholder = label,
  className = '',
  ...props
}: SearchFieldProps): React.ReactElement {
  return (
    // The outer box may be stretched by a grid; the inner one keeps the height of
    // the field, so the magnifier stays level with the text.
    <div className="w-full">
      <div className="relative">
        <AppIcon
          name="search"
          size="inline"
          className="text-text-theme-secondary pointer-events-none absolute inset-y-0 left-3 my-auto"
        />
        <Input
          {...props}
          type="text"
          aria-label={label}
          placeholder={placeholder}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          className={`!pr-11 !pl-9 ${className}`}
        />
        {value && (
          <IconButton
            icon="close"
            iconSize="inline"
            label="Clear search"
            onClick={() => onChange('')}
            className="absolute inset-y-0 right-0 my-auto"
          />
        )}
      </div>
    </div>
  );
}
