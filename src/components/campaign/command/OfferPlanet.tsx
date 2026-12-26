import React from 'react';

import type { PlanetConditions } from '@/lib/campaign/contracts/contractPlanet';
import type { IRosterUnitProjection } from '@/types/campaign/RosterUnitProjection';

import { Notice } from '@/components/ui';
import { harmfulAir } from '@/lib/campaign/readiness/airReadiness';
import { useAirRefusals } from '@/lib/campaign/readiness/useAirRefusals';
import { plural } from '@/utils/formatting/plural';

/** Which of the company's units the air or temperature of an offered planet keeps home. */
export function PlanetAirWarning({
  conditions,
  units,
}: {
  readonly conditions: PlanetConditions;
  readonly units: readonly IRosterUnitProjection[];
}): React.ReactElement | null {
  const refusals = useAirRefusals(units, harmfulAir(conditions));
  const barred = units.filter(({ unitId }) => refusals?.has(unitId));
  if (barred.length === 0) return null;
  const names = Array.from(new Set(barred.map(({ unitName }) => unitName)));
  return (
    <Notice tone="warning" className="mt-2" data-testid="offer-air-warning">
      {barred.length === units.length
        ? 'None of your units can fight on this planet.'
        : `${barred.length} of your ${plural(units.length, 'unit')} cannot fight on this planet: ${names.join(', ')}.`}
    </Notice>
  );
}
