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

/** British lists take no comma before "and". */
const LIST = new Intl.ListFormat('en-GB', { type: 'conjunction' });

/**
 * For each different effect on the company's units, how much longer repairs
 * take, this world's causes and, with maintenance checks on, how much higher
 * the rolls are; the units are named when it is not all of them. Nothing while
 * no condition applies or the star map is not there.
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
    { took: string; more: string; names: string[] }
  >();
  for (const { unitId, unitName } of units) {
    const { modifiers, causes, timeFactor } = planetWork(
      campaign,
      unitId,
      currentDate,
    );
    if (modifiers.length === 0) continue;
    const took = `${timeFactor} times as long: ${LIST.format(causes)}.`;
    const higher = modifiers.reduce((sum, { modifier }) => sum + modifier, 0);
    const more = options.checkMaintenance
      ? ` Maintenance rolls need ${higher} higher.`
      : '';
    const known = effects.get(took + more);
    if (known) known.names.push(unitName);
    else effects.set(took + more, { took, more, names: [unitName] });
  }

  return (
    <Notice tone="warning" className="mb-3" data-testid="planet-repair-notice">
      {effects.size > 0 &&
        Array.from(effects, ([key, { took, more, names }]) => (
          <p key={key}>
            Repairs
            {names.length < units.length && ` for ${LIST.format(names)}`} on{' '}
            {planet} take {took}
            {more}
          </p>
        ))}
    </Notice>
  );
}
