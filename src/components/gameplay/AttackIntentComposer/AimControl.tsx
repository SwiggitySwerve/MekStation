/**
 * "Aim At": one location of the focused target for the weapons that may aim.
 * The numbers beside it already include what aiming costs.
 */
import React from 'react';

import type { AimedLocation } from '@/types/gameplay/CombatLocationTypes';

import { useGameplaySelector } from '@/stores/useGameplayStore';

import type { IAimControl } from './composer.types';

export function AimControl({
  aim,
  className,
}: {
  readonly aim: IAimControl;
  readonly className?: string;
}): React.ReactElement {
  const setAimedLocation = useGameplaySelector((s) => s.setAimedLocation);
  return (
    <select
      aria-label="Aim At"
      title="A first roll of 6 to 8 hits this location. Any other roll hits a random one."
      data-testid="aim-at"
      className={className}
      value={aim.chosen ?? ''}
      onChange={({ target: { value } }) =>
        setAimedLocation(aim.targetId, (value || null) as AimedLocation | null)
      }
    >
      <option value="">No Aim</option>
      {aim.options.map(({ location, label }) => (
        <option key={location} value={location}>
          Aim: {label}
        </option>
      ))}
    </select>
  );
}
