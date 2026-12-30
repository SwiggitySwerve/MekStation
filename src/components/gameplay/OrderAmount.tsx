import React, { useId } from 'react';

import type { ICommandAmount } from '@/types/gameplay';

import { BattleCount } from './compactBattle/BattleFields';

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
  return (
    <div className="my-2 flex flex-col gap-2">
      {max > 1 && (
        <BattleCount
          label={label}
          value={value}
          min={1}
          max={max}
          onChange={onChange}
          describedBy={detailId}
        />
      )}
      <p id={detailId} aria-live="polite">
        {detail(value)}
      </p>
    </div>
  );
}
