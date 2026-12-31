/**
 * The Repair Bay's word on what the planet does to the work there.
 */
import React from 'react';

import type { ICampaign } from '@/types/campaign/Campaign';
import type { IRosterUnitProjection } from '@/types/campaign/RosterUnitProjection';

import { useStarMap } from '@/components/campaign/useStarMap';
import { Notice } from '@/components/ui';
import { isInTransit } from '@/lib/campaign/isInTransit';
import { planetWork } from '@/lib/campaign/maintenance/planetWork';

const LIST = new Intl.ListFormat('en', { type: 'conjunction' });

/**
 * One sentence for each different effect on the company's units, naming the
 * units when it is not all of them. Nothing while no condition applies or the
 * star map is not there.
 */
export function PlanetRepairNotice({
  campaign,
  units,
}: {
  readonly campaign: ICampaign;
  readonly units: readonly Pick<IRosterUnitProjection, 'unitId' | 'unitName'>[];
}): React.ReactElement | null {
  const { options, arrivesOn, currentDate, currentSystemId } = campaign;
  const isNeeded =
    !!options.planetAffectsRepairs &&
    !!currentSystemId &&
    !isInTransit(arrivesOn, currentDate);
  const { map } = useStarMap(isNeeded);
  if (!isNeeded || typeof map === 'string') return null;
  const planet =
    map.findSystem(currentSystemId, currentDate)?.name ?? currentSystemId;

  // The units each effect falls on, keyed by what is said about it.
  const effects = new Map<
    string,
    { what: string; effect: string; names: string[] }
  >();
  for (const { unitId, unitName } of units) {
    const { modifiers, timeFactor } = planetWork(campaign, unitId, currentDate);
    if (modifiers.length === 0) continue;
    const what = LIST.format(modifiers.map(({ name }) => name));
    const more = modifiers.reduce((sum, { modifier }) => sum + modifier, 0);
    const effect = `each repair hour takes ${timeFactor} hours${options.checkMaintenance ? `, and maintenance needs ${more} more` : ''}.`;
    const known = effects.get(`${what}|${effect}`);
    if (known) known.names.push(unitName);
    else effects.set(`${what}|${effect}`, { what, effect, names: [unitName] });
  }

  return (
    <Notice tone="warning" className="mb-3" data-testid="planet-repair-notice">
      {effects.size > 0 &&
        Array.from(effects, ([key, { what, effect, names }]) => (
          <p key={key}>
            {what} on {planet}
            {names.length < units.length && `, for ${LIST.format(names)}`}:{' '}
            {effect}
          </p>
        ))}
    </Notice>
  );
}
