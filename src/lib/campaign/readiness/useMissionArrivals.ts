import { useEffect, useMemo, useState } from 'react';

import type { IRosterUnitProjection } from '@/types/campaign/RosterUnitProjection';

import {
  type ILateArrival,
  type IReinforcementTerms,
  missionArrivals,
  readArrivalSpeeds,
  reinforcementsAmong,
} from '@/lib/campaign/encounter/missionArrivals';

interface IShownArrival extends ILateArrival {
  /** The battle's last turn, for a unit that comes after it. */
  readonly battleEnds?: number;
  /** Its force has not rolled yet: this is the turn when it is on time. */
  readonly open?: boolean;
}

/** When a unit would arrive beside the units now chosen. */
export type ArrivalOf = (
  unitId: string,
) => IShownArrival | 'start' | 'later' | 'turnedBack' | 'caught';

/**
 * The arrival of each roster unit, or undefined when everybody starts on the
 * map. While the designs are read, or when they cannot be, a unit from outside
 * the battle's force is only known to come later; the launch reads them again.
 */
export function useMissionArrivals(
  terms: IReinforcementTerms | undefined,
  units: readonly IRosterUnitProjection[],
  selected: readonly string[],
  lastTurn?: number,
): ArrivalOf | undefined {
  // One string carries everything read, so an equal roster never rereads.
  const key = useMemo(
    () =>
      JSON.stringify(
        reinforcementsAmong(terms, units).map(
          ({ unitId, unitRef, sourceVersion }) => ({
            unitId,
            unitRef,
            sourceVersion,
          }),
        ),
      ),
    [terms, units],
  );
  const [read, setRead] = useState<{
    readonly key: string;
    readonly speeds: ReadonlyMap<string, number> | undefined;
  }>();

  useEffect(() => {
    if (key === '[]') return undefined;
    let left = false;
    void readArrivalSpeeds(
      JSON.parse(key) as Parameters<typeof readArrivalSpeeds>[0],
    )
      .catch(() => undefined)
      .then((speeds) => {
        if (!left) setRead({ key, speeds });
      });
    return () => {
      left = true;
    };
  }, [key]);

  return useMemo(() => {
    if (!terms) return undefined;
    const speeds = read?.key === key ? read.speeds : undefined;
    return (unitId) => {
      if (terms.present.has(unitId)) return 'start';
      const rolled = terms.resultOf(terms.groupOf(unitId));
      if (terms.refusalOf(unitId))
        return rolled?.result === 'turnedBack' ? 'turnedBack' : 'caught';
      if (!speeds) return 'later';
      const sent = selected.includes(unitId) ? selected : [...selected, unitId];
      const arrival = missionArrivals(terms, sent, speeds).get(unitId);
      if (!arrival)
        return rolled ? 'start' : { turn: 1, delayed: false, open: true };
      return {
        ...arrival,
        ...(!rolled && { open: true }),
        ...(lastTurn !== undefined &&
          arrival.turn > lastTurn && { battleEnds: lastTurn }),
      };
    };
  }, [terms, key, read, selected, lastTurn]);
}
