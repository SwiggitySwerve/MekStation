import React, { useEffect, useRef } from 'react';

import { AppIcon } from './AppIcon';

/** Where you are in a set of steps. The row scrolls on a narrow screen. */
export function StepIndicator({
  steps,
  current,
  'data-testid': testId,
}: {
  steps: readonly string[];
  /** Index of the step you are on. */
  current: number;
  'data-testid'?: string;
}): React.ReactElement {
  const currentRef = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    currentRef.current?.scrollIntoView?.({
      block: 'nearest',
      inline: 'center',
    });
  }, [current]);

  return (
    <div className="overflow-x-auto py-1" data-testid={testId}>
      <ol className="mx-auto flex w-max items-center gap-2">
        {steps.map((step, index) => {
          const done = index < current;
          const here = index === current;
          return (
            <li key={step} className="flex items-center gap-2 text-sm">
              {index > 0 && (
                <span
                  aria-hidden="true"
                  className={`h-0.5 w-6 sm:w-10 ${done || here ? 'bg-accent' : 'bg-border-theme'}`}
                />
              )}
              <span
                ref={here ? currentRef : undefined}
                aria-current={here ? 'step' : undefined}
                className={`flex h-7 w-7 items-center justify-center rounded-full border text-xs font-bold ${
                  here
                    ? 'bg-accent text-on-accent border-accent'
                    : done
                      ? 'bg-accent/20 text-accent border-accent'
                      : 'bg-surface-raised text-text-theme-secondary border-border-theme'
                }`}
              >
                {done ? (
                  <AppIcon name="check" size="inline" label="Done" />
                ) : (
                  index + 1
                )}
              </span>
              <span
                className={
                  here ? 'text-accent font-medium' : 'text-text-theme-secondary'
                }
              >
                {step}
              </span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
