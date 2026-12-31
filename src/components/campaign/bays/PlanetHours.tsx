/**
 * Hours of repair work and, where the planet slows the work, what they come to
 * there. Only what is shown: the saved hours stay.
 */
import React from 'react';

import { formatTechHours } from '@/lib/campaign/repair/techHours';
import { plural } from '@/utils/formatting/plural';

/**
 * "12h", or "12h, 18h here" when `factor` is not 1, read out as which number is
 * which. `left` says these hours are what remains.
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
  const work = `${formatTechHours(hours)}h${rest}`;
  if (factor === 1) return <>{work}</>;
  const here = formatTechHours(hours * factor);
  return (
    <>
      <span aria-hidden="true">
        {work}, {here}h here
      </span>
      <span className="sr-only">
        {plural(Number(formatTechHours(hours)), 'hour')} of work{rest}, {here}{' '}
        hours on this world
      </span>
    </>
  );
}
