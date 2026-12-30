import React from 'react';

import type { IUnitGameState } from '@/types/gameplay';

import { AppIcon } from '@/components/ui/AppIcon';
import { type IShockStatus, shockStatus } from '@/utils/gameplay/tasers';

import { roundWording } from './battleLog/roundLabel';

const SIGN = {
  shutdown: 'power',
  interference: 'shock',
  feedback: 'shock',
} as const satisfies Record<IShockStatus['kind'], string>;

/** What a taser still does to the unit: an icon and the rounds left of each. */
export function ShockSigns({
  unit,
}: {
  readonly unit: Pick<IUnitGameState, 'shock'>;
}): React.ReactElement | null {
  const effects = shockStatus(unit);
  if (effects.length === 0) return null;
  return (
    <p
      className="mt-1 flex flex-wrap gap-x-3 text-sm font-semibold text-amber-600 tabular-nums dark:text-amber-400"
      data-testid="shock-signs"
    >
      {effects.map(({ kind, turns, text }) => {
        const label = roundWording(text);
        return (
          <span
            key={kind}
            role="img"
            aria-label={label}
            title={label}
            className="inline-flex items-center gap-1 whitespace-nowrap"
          >
            <AppIcon name={SIGN[kind]} className="size-4" />
            {turns}
          </span>
        );
      })}
    </p>
  );
}
