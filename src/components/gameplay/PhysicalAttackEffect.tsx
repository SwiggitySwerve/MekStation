import React from 'react';

import type { IPhysicalAttackOption } from '@/utils/gameplay/physicalAttacks/types';

import { AppIcon, type AppIconName } from '@/components/ui/AppIcon';

/** What a hit does to its target where it does no damage. */
export const EFFECT_WITHOUT_DAMAGE: Partial<
  Record<
    IPhysicalAttackOption['attackType'],
    {
      readonly icon: AppIconName;
      readonly value: string;
      readonly words: string;
    }
  >
> = {
  // The +1 of `pheromoneImpaired` in `toHit/calculate.ts`.
  'pheromone-gas': {
    icon: 'weapon',
    value: '+1',
    words: 'the target needs 1 more to hit with its weapons, all battle',
  },
  push: { icon: 'movement', value: '1', words: 'moves the target 1 hex' },
};

/** The icon and number of what an attack without damage does, if it has one. */
export function PhysicalAttackEffect({
  attackType,
  separator,
}: {
  readonly attackType: IPhysicalAttackOption['attackType'];
  /** What parts it from the roll before it. */
  readonly separator: string;
}): React.ReactElement | null {
  const effect = EFFECT_WITHOUT_DAMAGE[attackType];
  if (!effect) return null;
  return (
    <span className="whitespace-nowrap" title={effect.words}>
      {separator}
      <span className="sr-only">{effect.words}</span>
      <span aria-hidden="true">
        <AppIcon
          name={effect.icon}
          size="inline"
          className="mr-0.5 inline-block align-[-0.15em]"
        />
        <b>{effect.value}</b>
      </span>
    </span>
  );
}
