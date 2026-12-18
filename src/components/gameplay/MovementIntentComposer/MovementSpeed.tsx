/** @spec openspec/changes/immersive-mobile-battle/specs/tactical-map-interface/spec.md */
import React from 'react';

import { AppIcon } from '@/components/ui/AppIcon';
import { MovementType, type IBudgetOption } from '@/types/gameplay';

/**
 * Counted chevrons and capacity: one right chevron walks, two run, three
 * sprint, two upward chevrons jump.
 */
export function MovementSpeed({
  budget,
}: {
  readonly budget: Pick<IBudgetOption, 'mode' | 'budgetMp'>;
}): React.ReactElement {
  const { mode, budgetMp } = budget;
  const count =
    mode === MovementType.Walk ? 1 : mode === MovementType.Sprint ? 3 : 2;
  return (
    <span
      data-speed={mode}
      aria-hidden="true"
      className="inline-flex items-center font-bold tabular-nums"
    >
      {mode === MovementType.Stationary || mode === MovementType.Evade ? (
        <AppIcon
          name={mode === MovementType.Evade ? 'refresh' : 'pause'}
          className="size-5"
        />
      ) : (
        <svg
          viewBox="0 0 24 24"
          width="21"
          height="21"
          stroke="currentColor"
          fill="none"
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth="2.5"
        >
          <g
            transform={
              mode === MovementType.Jump ? 'rotate(-90 12 12)' : undefined
            }
          >
            {Array.from({ length: count }, (_, i) => (
              <path
                key={i}
                data-speed-mark=""
                d="m9 6 6 6-6 6"
                transform={`translate(${(i - (count - 1) / 2) * 6.5} 0)`}
              />
            ))}
          </g>
        </svg>
      )}
      {budgetMp}
    </span>
  );
}
