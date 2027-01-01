/**
 * Hours of repair work and, where the planet slows the work, what they come to
 * there. Only what is shown: the saved hours stay.
 */
import React from 'react';

import { formatTechHours } from '@/lib/campaign/repair/techHours';

/**
 * "12h", or "18h here (12h of work)" when `factor` is not 1. `left` says these
 * hours are what remains.
 */
export function PlanetHours({
  hours,
  factor,
  left = false,
}: {
  readonly hours: number;
  readonly factor: number;
  readonly left?: boolean;
}): React.ReactElement {
  const rest = left ? ' left' : '';
  const work = formatTechHours(hours);
  if (factor === 1) return <>{`${work}h${rest}`}</>;
  return (
    <>{`${formatTechHours(hours * factor)}h${rest} here (${work}h of work)`}</>
  );
}
