import React, { useId } from 'react';

import { AppIcon } from '@/components/ui/AppIcon';

interface IStarterChoice<T> {
  value: T;
  name: string;
  detail?: string;
}

interface IStarterChoicesProps<T> {
  legend: string;
  options: readonly IStarterChoice<T>[];
  selected: T;
  onSelect: (value: T) => void;
  columns?: string;
}

/** One native radio group per setting gives arrow-key movement and a single Tab stop. */
export function StarterChoices<T>({
  legend,
  options,
  selected,
  onSelect,
  columns = 'grid-cols-2',
}: IStarterChoicesProps<T>): React.ReactElement {
  const group = useId();
  return (
    <fieldset className="min-w-0">
      <legend className="text-text-theme-secondary mb-1 text-sm font-semibold">
        {legend}
      </legend>
      <div className={`grid gap-2 ${columns}`}>
        {options.map(({ value, name, detail }) => (
          <label
            key={name}
            className={`focus-within:outline-text-theme-primary rounded-control relative flex min-h-11 min-w-0 cursor-pointer flex-col justify-center border px-2 py-1 text-center text-sm leading-tight focus-within:outline-2 focus-within:outline-offset-2 max-[380px]:px-0.5 max-[380px]:text-xs ${
              value === selected
                ? 'bg-accent/15 text-accent border-accent font-semibold'
                : 'bg-surface-deep text-text-theme-primary border-edge-press hover:border-border-theme-strong'
            }`}
          >
            <input
              type="radio"
              name={group}
              aria-label={name}
              checked={value === selected}
              onChange={() => onSelect(value)}
              className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
            />
            <span>
              {value === selected && (
                <AppIcon
                  name="check"
                  size="inline"
                  className="absolute top-0.5 right-0.5"
                />
              )}
              {name}
            </span>
            {detail && (
              <span className="text-text-theme-secondary mt-0.5 text-xs font-normal tabular-nums">
                {detail}
              </span>
            )}
          </label>
        ))}
      </div>
    </fieldset>
  );
}
