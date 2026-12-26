import React, { useId } from 'react';

import type { ICommandAmount } from '@/types/gameplay';

import { Stepper } from '@/components/ui/Stepper';

/** The number an order carries: none when there was nothing to choose. */
export const chosenAmount = (
  amount: ICommandAmount | undefined,
  value: number,
): number | undefined => (amount && amount.max > 1 ? value : undefined);

/** Asks how many, and says what this many would do. */
export function OrderAmount({
  amount: { label, max, detail },
  value,
  onChange,
}: {
  readonly amount: ICommandAmount;
  readonly value: number;
  readonly onChange: (value: number) => void;
}): React.ReactElement {
  const detailId = useId();
  const set = (next: number) =>
    onChange(Math.min(max, Math.max(1, Math.round(next) || 1)));
  return (
    <div className="my-2 flex flex-col gap-2">
      {max > 1 && (
        <div className="flex flex-wrap items-center gap-2">
          <span aria-hidden="true">{label}</span>
          <Stepper
            label={label}
            value={value}
            min={1}
            max={max}
            onChange={set}
            onInput={(raw) => set(Number(raw))}
            describedBy={detailId}
          />
        </div>
      )}
      <p id={detailId} aria-live="polite">
        {detail(value)}
      </p>
    </div>
  );
}
