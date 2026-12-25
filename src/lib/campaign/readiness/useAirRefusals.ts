import { useEffect, useMemo, useState } from 'react';

import type { IRosterUnitProjection } from '@/types/campaign/RosterUnitProjection';

import {
  type AirRefusals,
  type BattleAir,
  NO_AIR_REFUSALS,
  readAirRefusals,
} from '@/lib/campaign/readiness/airReadiness';

/**
 * The units that cannot go into this harmful air, or null while their designs
 * are read. A design that cannot be read bars nobody here; the launch reads
 * them again.
 */
export function useAirRefusals(
  units: readonly IRosterUnitProjection[],
  air: BattleAir | undefined,
): AirRefusals | null {
  // One string carries everything read, so an equal roster never rereads.
  const { atmosphere, taint, temperature } = air ?? {};
  const key = useMemo(() => {
    return atmosphere
      ? JSON.stringify([
          units.map(({ unitId, unitRef, sourceVersion }) => ({
            unitId,
            unitRef,
            sourceVersion,
          })),
          { atmosphere, taint, temperature },
        ])
      : undefined;
  }, [units, atmosphere, taint, temperature]);
  const [read, setRead] = useState<{
    readonly key: string;
    readonly refusals: AirRefusals;
  }>();

  useEffect(() => {
    if (!key) return undefined;
    let left = false;
    void readAirRefusals(
      ...(JSON.parse(key) as Parameters<typeof readAirRefusals>),
    )
      .catch(() => NO_AIR_REFUSALS)
      .then((refusals) => {
        if (!left) setRead({ key, refusals });
      });
    return () => {
      left = true;
    };
  }, [key]);

  if (!key) return NO_AIR_REFUSALS;
  return read?.key === key ? read.refusals : null;
}
